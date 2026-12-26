import { afterAll, beforeAll, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { addDaysIsoDate } from "@anvil/shared";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { challenges, exercises, users } from "../db/schema.js";
import { localToday } from "../services/local-day.js";

let app: FastifyInstance;
const ids: string[] = [];
const today = localToday("UTC");
const day = (n: number) => addDaysIsoDate(today, n);
let bench: string;
let squat: string;
let run: string;
let plank: string;

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
  const all = await getDb().select().from(exercises);
  const shared = all.filter((e) => !e.userId);
  const lifts = shared.filter((e) => e.trackingType === "weight_reps");
  [bench, squat] = [lifts[0].id, lifts[1].id];
  run = shared.find((e) => e.trackingType === "distance_duration")!.id;
  plank = shared.find((e) => e.trackingType === "duration")!.id;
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
    payload: { email: `cd-${name}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: name },
  });
  const id = r.json().user.id as string;
  ids.push(id);
  const headers = { Authorization: `Bearer ${r.json().token}` };
  const call = async (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) => {
    const res = await app.inject({ method, url: `/api/v1${url}`, headers, payload });
    return { status: res.statusCode, body: res.json() };
  };
  return { id, call };
}
type Person = Awaited<ReturnType<typeof person>>;
type SetIn = { weight_kg?: number; reps?: number; distance_km?: number; duration_seconds?: number; set_type?: string; is_completed?: boolean };

async function train(p: Person, date: string, done: Record<string, SetIn[]>) {
  const res = await p.call("POST", "/workouts", {
    title: "Session",
    start_time: `${date}T00:01:00.000Z`,
    end_time: `${date}T00:31:00.000Z`,
    exercises: Object.entries(done).map(([exercise_id, sets], i) => ({
      exercise_id,
      order_index: i,
      sets: sets.map((s, n) => ({ set_index: n, set_type: "normal", is_completed: true, ...s })),
    })),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}
const make = (p: Person, metric: string, more: object = {}) =>
  p.call("POST", "/challenges", { title: `Test ${metric}`, metric, start_date: day(-3), end_date: day(3), visibility: "public", ...more });
const befriend = async (a: Person, b: Person) => {
  await a.call("POST", "/social/friends/request", { user_id: b.id });
  await b.call("POST", "/social/friends/request", { user_id: a.id });
};

it("counts every kind, with and without chosen exercises", async () => {
  const p = await person("Counter");
  await train(p, day(-10), { [bench]: [{ weight_kg: 100, reps: 1 }] });
  await train(p, day(-3), {
    [bench]: [{ weight_kg: 200, reps: 1, set_type: "warmup" }, { weight_kg: 110, reps: 1 }, { weight_kg: 300, reps: 1, is_completed: false }],
    [run]: [{ distance_km: 5.25, duration_seconds: 1500 }],
  });
  await train(p, day(-2), { [bench]: [{ weight_kg: 60, reps: 10 }], [plank]: [{ duration_seconds: 90 }] });
  await train(p, day(0), { [squat]: [{ weight_kg: 150, reps: 1 }] });
  const score = async (metric: string, exercise_ids: string[] = []) => {
    const res = await make(p, metric, { exercise_ids });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.standings[0].score;
  };
  expect(await score("workouts")).toBe(3);
  expect(await score("workouts", [bench])).toBe(2);
  expect(await score("active_days", [squat])).toBe(1);
  expect(await score("streak")).toBe(2);
  expect(await score("duration")).toBe(3 * 1800);
  expect(await score("volume", [bench])).toBe(710);
  expect(await score("volume", [bench, squat])).toBe(860);
  expect(await score("sets", [squat])).toBe(1);
  expect(await score("reps", [bench])).toBe(11);
  expect(await score("reps")).toBe(12);
  expect(await score("distance")).toBe(5.25);
  expect(await score("exercise_time", [plank])).toBe(90);
  expect(await score("heaviest", [bench])).toBe(110);
  expect(await score("one_rm", [bench, squat])).toBe(260);
  // From 100 kg before the start to 110 kg; the squat is new, so its first workout is where it starts
  expect(await score("one_rm_gain", [bench])).toBe(10);
  expect(await score("one_rm_gain", [bench, squat])).toBe(10);
  expect(await score("one_rm_gain_pct", [bench])).toBe(10);
});

it("refuses exercises that don't fit", async () => {
  const p = await person("Picky");
  const status = async (metric: string, exercise_ids: string[]) => (await make(p, metric, { exercise_ids })).status;
  expect(await status("one_rm_gain", [])).toBe(400);
  expect(await status("one_rm_gain", [run])).toBe(400);
  expect(await status("distance", [bench])).toBe(400);
  expect(await status("duration", [bench])).toBe(400);
  const own = await p.call("POST", "/exercises", { name: "My own lift", primary_muscle: "chest", equipment: "barbell", tracking_type: "weight_reps" });
  expect(own.status, JSON.stringify(own.body)).toBe(201);
  expect(await status("volume", [own.body.exercise.id])).toBe(400);
});

it("lists public ones for everyone and keeps private ones and codes to members", async () => {
  const [owner, other] = [await person("Owner"), await person("Other")];
  const open = (await make(owner, "workouts")).body;
  const closed = (await make(owner, "workouts", { visibility: "private" })).body;
  const old = (await owner.call("POST", "/challenges", { title: "Old app", metric: "sets", start_date: today, end_date: today })).body;
  expect(old.visibility).toBe("private");

  const found = async () => ((await other.call("GET", "/challenges/discover")).body.challenges as Array<{ id: string }>).map((c) => c.id);
  expect(await found()).toContain(open.id);
  expect(await found()).not.toContain(closed.id);
  const look = await other.call("GET", `/challenges/${open.id}`);
  expect(look.body).toMatchObject({ is_member: false, invite_code: null, member_count: 1, my_rank: null });
  expect((await other.call("GET", `/challenges/${closed.id}`)).status).toBe(404);
  expect((await other.call("POST", `/challenges/${closed.id}/join`)).status).toBe(404);
  expect((await other.call("PATCH", `/challenges/${open.id}`, { visibility: "private" })).status).toBe(404);

  const joined = await other.call("POST", `/challenges/${open.id}/join`);
  expect(joined.body).toMatchObject({ is_member: true, member_count: 2, invite_code: open.invite_code });
  expect(await found()).not.toContain(open.id);
  expect((await other.call("POST", "/challenges/join", { code: closed.invite_code })).status).toBe(200);

  const over = (await make(owner, "workouts", { start_date: day(-9), end_date: day(-5) })).body;
  expect(await found()).not.toContain(over.id);
  expect((await other.call("POST", `/challenges/${over.id}/join`)).status).toBe(400);

  const stranger = await person("Blocked");
  await owner.call("POST", `/social/blocks/${stranger.id}`, {});
  expect((await stranger.call("GET", "/challenges/discover")).body.challenges.map((c: { id: string }) => c.id)).not.toContain(open.id);
  expect((await stranger.call("GET", `/challenges/${open.id}`)).status).toBe(404);
  expect((await stranger.call("POST", "/challenges/join", { code: open.invite_code })).status).toBe(404);
});

it("invites only people who follow each other, and asks them once", async () => {
  const [owner, friend, fan] = [await person("Host"), await person("Friend"), await person("Fan")];
  await befriend(owner, friend);
  await fan.call("POST", "/social/friends/request", { user_id: owner.id });
  const c = (await make(owner, "workouts", { visibility: "private" })).body;

  expect((await owner.call("GET", `/challenges/${c.id}/friends`)).body.friends).toMatchObject([{ id: friend.id, state: null }]);
  expect((await owner.call("POST", `/challenges/${c.id}/invites`, { user_ids: [fan.id] })).status).toBe(403);
  expect((await fan.call("POST", `/challenges/${c.id}/invites`, { user_ids: [owner.id] })).status).toBe(404);
  expect((await owner.call("POST", `/challenges/${c.id}/invites`, { user_ids: [friend.id] })).body.invited).toBe(1);
  expect((await friend.call("GET", "/challenges")).body.invites).toMatchObject([{ id: c.id, invited_by: "Host" }]);
  expect((await friend.call("GET", "/notifications")).body.notifications[0]).toMatchObject({ type: "challenge_invite", challenge: { id: c.id, title: c.title } });

  await friend.call("DELETE", `/challenges/${c.id}/invite`);
  expect((await friend.call("GET", "/challenges")).body.invites).toEqual([]);
  expect((await friend.call("POST", `/challenges/${c.id}/join`)).status).toBe(404);
  expect((await owner.call("POST", `/challenges/${c.id}/invites`, { user_ids: [friend.id] })).body.invited).toBe(0);

  const second = (await make(owner, "workouts", { visibility: "private" })).body;
  await owner.call("POST", `/challenges/${second.id}/invites`, { user_ids: [friend.id] });
  expect((await friend.call("POST", `/challenges/${second.id}/join`)).body.is_member).toBe(true);
  expect((await friend.call("GET", "/challenges")).body.invites).toEqual([]);
});

it("shares places on a tie and tells everyone once how it ended", async () => {
  const [a, b, idle] = [await person("TieA"), await person("TieB"), await person("Idle")];
  const c = (await make(a, "workouts")).body;
  await b.call("POST", `/challenges/${c.id}/join`);
  await idle.call("POST", `/challenges/${c.id}/join`);
  await train(a, day(-3), { [bench]: [{ weight_kg: 50, reps: 5 }] });
  await train(b, day(-3), { [bench]: [{ weight_kg: 50, reps: 5 }] });
  await getDb().update(challenges).set({ endDate: day(-3) }).where(eq(challenges.id, c.id));
  const board = (await a.call("GET", `/challenges/${c.id}`)).body;
  expect(board.standings.map((s: { rank: number }) => s.rank)).toEqual([1, 1, 3]);
  const results = async (p: Person) =>
    (await p.call("GET", "/notifications")).body.notifications.filter((n: { type: string }) => n.type === "challenge_result");
  expect(await results(b)).toMatchObject([{ place: 1, challenge: { id: c.id } }]);
  expect(await results(b)).toHaveLength(1);
  expect(await results(idle)).toHaveLength(0);
});

it("lets people report a challenge", async () => {
  const [owner, reader] = [await person("Rude"), await person("Reader")];
  const c = (await make(owner, "workouts")).body;
  const report = { target_type: "challenge", target_id: c.id, reason: "inappropriate" };
  expect((await reader.call("POST", "/social/reports", report)).status).toBe(201);
  expect((await owner.call("POST", "/social/reports", report)).status).toBe(400);
});
