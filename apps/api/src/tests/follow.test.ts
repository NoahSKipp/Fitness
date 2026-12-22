import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
async function reg(tag: string) {
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `fo-${tag}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: tag },
  });
  ids.push(r.json().user.id);
  return { id: r.json().user.id as string, auth: { Authorization: `Bearer ${r.json().token}` } };
}

describe("follow model", () => {
  it("public profiles follow instantly, private need approval, counts and compare work", async () => {
    const a = await reg("a");
    const b = await reg("b");
    const c = await reg("c");
    await app.inject({ method: "PATCH", url: "/api/v1/auth/me", headers: c.auth, payload: { is_private: true } });

    const f1 = await app.inject({ method: "POST", url: "/api/v1/social/friends/request", headers: a.auth, payload: { user_id: b.id } });
    expect(f1.json().status).toBe("accepted");
    const f2 = await app.inject({ method: "POST", url: "/api/v1/social/friends/request", headers: a.auth, payload: { user_id: c.id } });
    expect(f2.json().status).toBe("pending");

    const profB = await app.inject({ method: "GET", url: `/api/v1/social/profile/${b.id}`, headers: a.auth });
    expect(profB.json().friendship_status).toBe("following");
    expect(profB.json().stats.followers_count).toBe(1);
    expect(profB.json().stats.weekly_hours).toHaveLength(12);
    const profBasB = await app.inject({ method: "GET", url: `/api/v1/social/profile/${a.id}`, headers: b.auth });
    expect(profBasB.json().follows_you).toBe(true);
    expect(profBasB.json().stats.following_count).toBe(1);

    // private profile stays locked until accepted
    const lock = await app.inject({ method: "GET", url: `/api/v1/social/profile/${c.id}`, headers: a.auth });
    expect(lock.json().profile_locked).toBe(true);
    expect((await app.inject({ method: "GET", url: `/api/v1/social/compare/${c.id}`, headers: a.auth })).statusCode).toBe(403);
    await app.inject({ method: "POST", url: `/api/v1/social/friends/${f2.json().friendship_id}/accept`, headers: c.auth });
    expect((await app.inject({ method: "GET", url: `/api/v1/social/profile/${c.id}`, headers: a.auth })).json().profile_locked).toBe(false);

    const cmp = await app.inject({ method: "GET", url: `/api/v1/social/compare/${b.id}`, headers: a.auth });
    expect(cmp.statusCode).toBe(200);
    expect(cmp.json().me.lifts).toHaveLength(5);
    expect(cmp.json().them.user.id).toBe(b.id);

    const list = await app.inject({ method: "GET", url: "/api/v1/social/friends", headers: b.auth });
    expect(list.json().followers).toHaveLength(1);
    expect(list.json().followers[0].i_follow_back).toBe(false);
  });
});
