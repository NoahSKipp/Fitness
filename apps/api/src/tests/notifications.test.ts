import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { users, workoutPosts } from "../db/schema.js";

let app: FastifyInstance;
type Person = { id: string; auth: { Authorization: string } };
const ids: string[] = [];

beforeAll(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  await app.ready();
});
afterAll(async () => {
  for (const id of ids) await getDb().delete(users).where(eq(users.id, id));
  await app.close();
  await closeDb();
});

async function reg(tag: string): Promise<Person> {
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `no-${tag}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: tag },
  });
  ids.push(r.json().user.id);
  return { id: r.json().user.id, auth: { Authorization: `Bearer ${r.json().token}` } };
}
const call = (who: Person, method: "GET" | "POST" | "DELETE" | "PATCH", url: string, payload?: object) =>
  app.inject({ method, url: `/api/v1${url}`, headers: who.auth, payload });
const inbox = async (who: Person) => (await call(who, "GET", "/notifications")).json();
async function post(owner: Person, visibility: "public" | "friends" | "private") {
  const [p] = await getDb().insert(workoutPosts).values({ userId: owner.id, title: "Push day", visibility }).returning();
  return p.id;
}

describe("notifications", () => {
  it("reports likes and comments to the post owner only, and unliking takes it back", async () => {
    const [owner, fan] = [await reg("owner"), await reg("fan")];
    const id = await post(owner, "public");
    await call(owner, "POST", `/social/posts/${id}/like`);
    expect((await inbox(owner)).notifications).toHaveLength(0);

    await call(fan, "POST", `/social/posts/${id}/like`);
    await call(fan, "POST", `/social/posts/${id}/comments`, { content: "Strong!" });
    const box = await inbox(owner);
    expect(box.unread_count).toBe(2);
    expect(box.notifications[0]).toMatchObject({
      type: "comment", comment: "Strong!", read: false, post: { id, title: "Push day" }, actor: { id: fan.id },
    });
    expect((await inbox(fan)).notifications).toHaveLength(0);

    await call(fan, "POST", `/social/posts/${id}/like`);
    expect((await inbox(owner)).notifications.map((n: { type: string }) => n.type)).toEqual(["comment"]);
    expect((await call(owner, "GET", `/social/posts/${id}`)).json().post.id).toBe(id);
  });

  it("marks only your own notifications as read", async () => {
    const [owner, fan] = [await reg("owner2"), await reg("fan2")];
    await call(fan, "POST", `/social/posts/${await post(owner, "public")}/like`);
    const [n] = (await inbox(owner)).notifications;
    await call(fan, "POST", "/notifications/read", { ids: [n.id] });
    expect((await call(owner, "GET", "/notifications/unread-count")).json().unread_count).toBe(1);
    expect((await call(owner, "POST", "/notifications/read", { ids: [n.id] })).json().unread_count).toBe(0);
    expect((await call(owner, "GET", "/notifications?unread=true")).json().notifications).toHaveLength(0);
  });

  it("covers follows, requests and approvals", async () => {
    const [a, b, priv] = [await reg("a"), await reg("b"), await reg("priv")];
    await call(priv, "PATCH", "/auth/me", { is_private: true });
    await call(a, "POST", "/social/friends/request", { user_id: b.id });
    expect((await inbox(b)).notifications[0]).toMatchObject({ type: "follow", following: null });

    const req = (await call(a, "POST", "/social/friends/request", { user_id: priv.id })).json();
    expect((await inbox(priv)).notifications[0]).toMatchObject({ type: "follow_request", friendship_id: req.friendship_id });
    await call(priv, "POST", `/social/friends/${req.friendship_id}/accept`);
    const again = await call(priv, "POST", `/social/friends/${req.friendship_id}/accept`);
    expect(again.statusCode).toBe(200);
    expect((await inbox(priv)).notifications[0]).toMatchObject({ type: "follow", read: true });
    expect((await inbox(a)).notifications).toHaveLength(1);
    expect((await inbox(a)).notifications[0]).toMatchObject({ type: "follow_accepted", following: "accepted" });

    await call(a, "DELETE", `/social/friends/${req.friendship_id}`);
    expect((await inbox(priv)).notifications).toHaveLength(0);
  });

  it("keeps hidden posts closed and hides blocked people", async () => {
    const [owner, other] = [await reg("owner3"), await reg("other3")];
    for (const visibility of ["private", "friends"] as const) {
      const id = await post(owner, visibility);
      expect((await call(other, "GET", `/social/posts/${id}`)).statusCode).toBe(404);
      expect((await call(other, "POST", `/social/posts/${id}/like`)).statusCode).toBe(404);
      expect((await call(other, "POST", `/social/posts/${id}/comments`, { content: "x" })).statusCode).toBe(404);
    }
    const open = await post(owner, "public");
    await call(other, "POST", `/social/posts/${open}/like`);
    expect((await inbox(owner)).unread_count).toBe(1);
    await call(owner, "POST", `/social/blocks/${other.id}`);
    expect(await inbox(owner)).toMatchObject({ unread_count: 0, notifications: [] });
  });
});
