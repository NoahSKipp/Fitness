import { afterAll, beforeAll, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { users } from "../db/schema.js";

let app: FastifyInstance;
const ids: string[] = [];
beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
});
afterAll(async () => {
  for (const id of ids) await getDb().delete(users).where(eq(users.id, id));
  await app.close();
  await closeDb();
});

async function person(name: string) {
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `cm-${name}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: name },
  });
  ids.push(r.json().user.id);
  const call = async (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) => {
    const res = await app.inject({ method, url: `/api/v1${url}`, headers: { Authorization: `Bearer ${r.json().token}` }, payload });
    return { status: res.statusCode, body: res.json() };
  };
  const inbox = async () => ((await call("GET", "/notifications")).body.notifications as Array<{ type: string; comment: string }>).map((n) => `${n.type}:${n.comment}`);
  return { id: r.json().user.id as string, call, inbox };
}

async function setup() {
  const [owner, ana, ben] = [await person("Owner"), await person("Ana"), await person("Ben")];
  const exercise = (await owner.call("GET", "/exercises?q=bench")).body.exercises[0].id;
  const now = Date.now();
  const make = async () => {
    const workout = await owner.call("POST", "/workouts", {
      title: "Push",
      visibility: "public",
      start_time: new Date(now - 3_600_000).toISOString(),
      end_time: new Date(now).toISOString(),
      exercises: [{ exercise_id: exercise, sets: [{ weight_kg: 60, reps: 5 }] }],
    });
    return workout.body.post_id as string;
  };
  const post = await make();
  const say = async (who: typeof ana, content: string, reply_to?: string, on = post) => who.call("POST", `/social/posts/${on}/comments`, { content, reply_to });
  const list = async (who: typeof ana) => (await who.call("GET", `/social/posts/${post}/comments`)).body.comments;
  return { owner, ana, ben, post, make, say, list };
}

it("threads replies one level deep and tells the right people", async () => {
  const { owner, ana, ben, post, make, say, list } = await setup();
  const first = (await say(ana, "Strong!")).body.comment;
  const second = (await say(owner, "Thanks", first.id)).body.comment;
  expect(second).toMatchObject({ parent_id: first.id, reply_to: null, like_count: 0 });
  const third = (await say(ben, "Agreed", second.id)).body.comment;
  expect(third).toMatchObject({ parent_id: first.id, reply_to: "Owner" });
  expect((await list(ana)).map((c: { parent_id: string; reply_to: string }) => [c.parent_id, c.reply_to])).toEqual([
    [null, null],
    [first.id, null],
    [first.id, "Owner"],
  ]);
  expect(await ana.inbox()).toEqual(["comment_reply:Thanks"]);
  // The owner is answered on their own post: one message, not two
  expect(await owner.inbox()).toEqual(["comment_reply:Agreed", "comment:Strong!"]);

  const shown = (await ana.call("GET", `/social/posts/${post}`)).body.post;
  expect(shown.comment_count).toBe(3);
  expect(shown.recent_comments.map((c: { content: string }) => c.content)).toEqual(["Strong!"]);

  expect((await say(ben, "Wrong post", first.id, await make())).status).toBe(404);
  await ana.call("DELETE", `/social/comments/${first.id}`);
  expect(await list(ben)).toEqual([]);
});

it("likes a comment once and forgets the notification with the like", async () => {
  const { ana, ben, say, list } = await setup();
  const c = (await say(ana, "Nice")).body.comment;
  await ben.call("PUT", `/social/comments/${c.id}/like`);
  expect((await ben.call("PUT", `/social/comments/${c.id}/like`)).body).toEqual({ liked_by_me: true, like_count: 1 });
  expect((await list(ben))[0]).toMatchObject({ like_count: 1, liked_by_me: true });
  expect((await list(ana))[0]).toMatchObject({ like_count: 1, liked_by_me: false });
  expect(await ana.inbox()).toEqual(["comment_like:Nice"]);
  expect((await ben.call("DELETE", `/social/comments/${c.id}/like`)).body).toEqual({ liked_by_me: false, like_count: 0 });
  expect(await ana.inbox()).toEqual([]);
});

it("keeps out people who are blocked or can't see the post", async () => {
  const { owner, ana, ben, post, say, list } = await setup();
  const c = (await say(ana, "Hello")).body.comment;
  await say(owner, "Hi Ana", c.id);
  await ana.call("POST", `/social/blocks/${ben.id}`);
  expect(await list(ben)).toEqual([]);
  expect((await ben.call("GET", `/social/posts/${post}`)).body.post.comment_count).toBe(0);
  expect((await ben.call("PUT", `/social/comments/${c.id}/like`)).status).toBe(404);
  expect((await say(ben, "Hey", c.id)).status).toBe(404);

  await owner.call("PATCH", `/social/posts/${post}`, { visibility: "private" });
  expect((await ana.call("PUT", `/social/comments/${c.id}/like`)).status).toBe(404);
  const before = await ana.inbox();
  expect((await say(owner, "Only for me now", c.id)).status).toBe(201);
  expect(await ana.inbox()).toEqual(before);
});
