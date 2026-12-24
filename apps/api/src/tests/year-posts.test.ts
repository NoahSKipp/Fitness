import { afterAll, beforeAll, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, inArray } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { users } from "../db/schema.js";

type Person = { id: string; auth: Record<string, string> };
let app: FastifyInstance;
let author: Person;
let viewer: Person;
const call = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, who: Person, payload?: object) =>
  app.inject({ method, url: `/api/v1${url}`, headers: who.auth, ...(payload ? { payload } : {}) });
const photo = (s: string) => `data:image/jpeg;base64,${s}`;
const feed = async (who: Person, scope: string) =>
  (await call("GET", `/social/feed?scope=${scope}&limit=50`, who)).json().posts as Array<{ id: string }>;

beforeAll(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  const register = async (name: string): Promise<Person> => {
    const r = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: `year-post-${name}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: name },
    });
    return { id: r.json().user.id, auth: { Authorization: `Bearer ${r.json().token}` } };
  };
  author = await register("author");
  viewer = await register("viewer");
});
afterAll(async () => {
  await getDb().delete(users).where(inArray(users.id, [author.id, viewer.id]));
  await app.close();
  await closeDb();
});

it("puts year in review cards in the feed, with all pictures on request", async () => {
  const body = { year: 2026, caption: " What a year ", photos: ["AAAA", "BBBB", "CCCC"].map(photo), visibility: "public" };
  const made = await call("POST", "/social/year-posts", author, body);
  expect(made.statusCode).toBe(201);
  const { post } = made.json();
  expect(post).toMatchObject({ title: "My 2026 in Iron", caption: "What a year", workout: null, review_year: 2026, photo_url: photo("AAAA"), photo_count: 3 });

  expect((await feed(viewer, "all")).find((p) => p.id === post.id)).toMatchObject({ photo_count: 3 });
  expect((await feed(author, "mine")).map((p) => p.id)).toContain(post.id);
  expect((await call("GET", `/social/profile/${author.id}`, viewer)).json().posts[0].id).toBe(post.id);
  expect((await call("GET", `/social/posts/${post.id}/photos`, viewer)).json().photos).toEqual(body.photos);

  await getDb().update(users).set({ isAdmin: true }).where(eq(users.id, viewer.id));
  await call("POST", "/social/reports", viewer, { target_type: "post", target_id: post.id, reason: "other" });
  const reports = (await call("GET", "/admin/moderation/reports", viewer)).json().items as Array<{ target_id: string; content: object }>;
  expect(reports.find((r) => r.target_id === post.id)?.content).toMatchObject({ photo_urls: body.photos });
  await getDb().update(users).set({ isAdmin: false }).where(eq(users.id, viewer.id));

  // A private post hides the other pictures as well
  await call("PATCH", `/social/posts/${post.id}`, author, { visibility: "private" });
  expect((await call("GET", `/social/posts/${post.id}/photos`, viewer)).statusCode).toBe(404);
  expect((await feed(viewer, "all")).map((p) => p.id)).not.toContain(post.id);
  expect((await call("DELETE", `/social/posts/${post.id}`, author)).statusCode).toBe(200);
});

it("refuses anything that is not a few pictures", async () => {
  for (const photos of [[], ["https://example.com/a.jpg"], Array(13).fill(photo("AAAA"))]) {
    expect((await call("POST", "/social/year-posts", author, { year: 2026, photos })).statusCode).toBe(400);
  }
});
