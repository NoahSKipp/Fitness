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
    payload: { email: `ch-${tag}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: tag },
  });
  ids.push(r.json().user.id);
  return { id: r.json().user.id as string, auth: { Authorization: `Bearer ${r.json().token}` } };
}

describe("challenges and reactions", () => {
  it("creates, joins by code, ranks members and lets them leave", async () => {
    const a = await reg("a");
    const b = await reg("b");
    const today = new Date().toISOString().slice(0, 10);
    const create = await app.inject({
      method: "POST",
      url: "/api/v1/challenges",
      headers: a.auth,
      payload: { title: "Winter volume", metric: "workouts", start_date: today, end_date: today },
    });
    expect(create.statusCode).toBe(201);
    const code = create.json().invite_code as string;
    expect(create.json().standings).toHaveLength(1);

    const bad = await app.inject({ method: "POST", url: "/api/v1/challenges", headers: a.auth, payload: { title: "x1", metric: "sets", start_date: today, end_date: "2000-01-01" } });
    expect(bad.statusCode).toBe(400);

    const join = await app.inject({ method: "POST", url: "/api/v1/challenges/join", headers: b.auth, payload: { code: code.toLowerCase() } });
    expect(join.statusCode).toBe(200);
    expect(join.json().standings).toHaveLength(2);
    expect((await app.inject({ method: "POST", url: "/api/v1/challenges/join", headers: b.auth, payload: { code: "NOPE0000" } })).statusCode).toBe(404);

    const list = await app.inject({ method: "GET", url: "/api/v1/challenges", headers: b.auth });
    expect(list.json().challenges[0].status).toBe("active");

    const leave = await app.inject({ method: "DELETE", url: `/api/v1/challenges/${create.json().id}/leave`, headers: b.auth });
    expect(leave.json().ok).toBe(true);
    expect((await app.inject({ method: "GET", url: "/api/v1/challenges", headers: b.auth })).json().challenges).toHaveLength(0);
    expect((await app.inject({ method: "GET", url: "/api/v1/challenges", headers: a.auth })).json().challenges[0].standings).toHaveLength(1);
  });

  it("reactions switch, toggle off and show up in the feed counts", async () => {
    const a = await reg("ra");
    const b = await reg("rb");
    const now = new Date();
    const exList = await app.inject({ method: "GET", url: "/api/v1/exercises?q=bench", headers: a.auth });
    const exId = (exList.json().exercises as Array<{ id: string }>)[0].id;
    const w = await app.inject({
      method: "POST",
      url: "/api/v1/workouts",
      headers: a.auth,
      payload: { title: "Push", start_time: new Date(now.getTime() - 30 * 60_000).toISOString(), end_time: now.toISOString(), exercises: [{ exercise_id: exId, order_index: 0, sets: [{ set_index: 0, set_type: "normal", weight_kg: 60, reps: 5, is_completed: true }] }] },
    });
    expect(w.statusCode, w.body).toBe(201);
    const postRes = await app.inject({
      method: "POST",
      url: "/api/v1/social/posts",
      headers: a.auth,
      payload: { workout_id: w.json().workout.id, title: "Push", caption: "x", visibility: "public" },
    });
    expect(postRes.statusCode, postRes.body).toBeLessThan(300);
    const pid = postRes.json().post.id;
    await app.inject({ method: "POST", url: "/api/v1/social/friends/request", headers: b.auth, payload: { user_id: a.id } });
    const r1 = await app.inject({ method: "POST", url: `/api/v1/social/posts/${pid}/like`, headers: b.auth, payload: { reaction: "fire" } });
    expect(r1.json().reactions).toEqual({ fire: 1 });
    const r2 = await app.inject({ method: "POST", url: `/api/v1/social/posts/${pid}/like`, headers: b.auth, payload: { reaction: "trophy" } });
    expect(r2.json()).toMatchObject({ liked: true, my_reaction: "trophy", like_count: 1 });
    const r3 = await app.inject({ method: "POST", url: `/api/v1/social/posts/${pid}/like`, headers: b.auth, payload: { reaction: "trophy" } });
    expect(r3.json()).toMatchObject({ liked: false, like_count: 0 });
  });

  it("stores a routine rotation on the profile and validates it", async () => {
    const a = await reg("rot");
    const today = new Date().toISOString().slice(0, 10);
    const rid = "00000000-0000-4000-8000-00000000000a";
    const rotation = { slots: [{ routine_id: rid }, { routine_id: null }], anchor_date: today, anchor_index: 0, reset: { enabled: true, type: "weekly", weekday: 0, idle_days: 7 } };
    const ok = await app.inject({ method: "PATCH", url: "/api/v1/auth/me", headers: a.auth, payload: { routine_rotation: rotation } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.routine_rotation).toEqual(rotation);
    const me = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: a.auth });
    expect(me.json().user.routine_rotation.slots).toHaveLength(2);
    const bad = await app.inject({ method: "PATCH", url: "/api/v1/auth/me", headers: a.auth, payload: { routine_rotation: { ...rotation, slots: [] } } });
    expect(bad.statusCode).toBe(400);
    const cleared = await app.inject({ method: "PATCH", url: "/api/v1/auth/me", headers: a.auth, payload: { routine_rotation: null } });
    expect(cleared.json().user.routine_rotation).toBeNull();
  });
});
