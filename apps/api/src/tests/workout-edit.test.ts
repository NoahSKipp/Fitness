import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, workoutPosts } from "../db/schema.js";

let app: FastifyInstance;
let tokenA = "";
let tokenB = "";
let benchId = "";
let squatId = "";
const stamp = Date.now();

const register = async (tag: string) => {
  const res = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `wedit-${tag}-${stamp}@anvil.local`, password: "StrongPassword123!", display_name: `Edit ${tag}` },
  });
  expect(res.statusCode).toBe(201);
  return res.json().token as string;
};

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
  tokenA = await register("a");
  tokenB = await register("b");
  const rows = await getDb().select().from(exercises).limit(3);
  benchId = rows[0].id;
  squatId = rows[1].id;
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

async function logWorkout() {
  const start = await app.inject({
    method: "POST",
    url: "/api/v1/workouts/active",
    headers: { authorization: `Bearer ${tokenA}` },
    payload: { title: "Push day" },
  });
  const id = start.json().workout.id as string;
  const fin = await app.inject({
    method: "POST",
    url: `/api/v1/workouts/active/${id}/finish`,
    headers: { authorization: `Bearer ${tokenA}` },
    payload: {
      title: "Push day",
      duration_seconds: 1800,
      exercises: [
        {
          exercise_id: benchId,
          sets: [{ set_index: 0, set_type: "normal", weight_kg: 100, reps: 5, is_completed: true }],
        },
      ],
    },
  });
  expect(fin.statusCode).toBe(200);
  return { id, postId: fin.json().post_id as string };
}

describe("editing completed workouts", () => {
  it("changes weights, reps, exercises, title and notes, then recalculates totals and PRs", async () => {
    const { id, postId } = await logWorkout();

    const res = await app.inject({
      method: "PUT",
      url: `/api/v1/workouts/${id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        title: "Heavy push",
        description: "Fixed a typo in my numbers",
        gym: "Iron Works",
        exercises: [
          {
            exercise_id: benchId,
            sets: [
              { set_index: 0, set_type: "normal", weight_kg: 110, reps: 6, is_completed: true },
              { set_index: 1, set_type: "normal", weight_kg: 110, reps: 5, is_completed: true },
            ],
          },
          {
            exercise_id: squatId,
            sets: [{ set_index: 0, set_type: "normal", weight_kg: 140, reps: 3, is_completed: true }],
          },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    const w = res.json().workout;
    expect(w.title).toBe("Heavy push");
    expect(w.gym).toBe("Iron Works");
    expect(w.status).toBe("completed");
    expect(w.exercises).toHaveLength(2);
    expect(w.total_sets).toBe(3);
    expect(w.total_volume_kg).toBe(110 * 6 + 110 * 5 + 140 * 3);
    expect(w.exercises[0].sets[0].weight_kg).toBe(110);
    expect(w.personal_records.length).toBeGreaterThan(0);

    const [post] = await getDb().select().from(workoutPosts).where(eq(workoutPosts.id, postId));
    expect(post.title).toBe("Heavy push");
    expect(post.caption).toBe("Fixed a typo in my numbers");
    expect(post.visibility).toBe("public");
  });

  it("recomputes duration when the times change and rejects an end before the start", async () => {
    const { id } = await logWorkout();
    const start = new Date(Date.now() - 3 * 3600_000);
    const ok = await app.inject({
      method: "PUT",
      url: `/api/v1/workouts/${id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { start_time: start.toISOString(), end_time: new Date(start.getTime() + 3600_000).toISOString() },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().workout.duration_seconds).toBe(3600);

    const bad = await app.inject({
      method: "PUT",
      url: `/api/v1/workouts/${id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { end_time: new Date(start.getTime() - 1000).toISOString() },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("moves and trims heart-rate samples when the times change", async () => {
    const start = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/active",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { title: "HR day" },
    });
    const id = start.json().workout.id as string;
    const t0 = Date.now() - 2 * 3600_000;
    const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
    await app.inject({
      method: "PUT",
      url: `/api/v1/workouts/active/${id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { start_time: at(0) },
    });
    await app.inject({
      method: "POST",
      url: `/api/v1/workouts/active/${id}/finish`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: {
        title: "HR day",
        end_time: at(60),
        duration_seconds: 3600,
        heart_rate_samples: [
          { timestamp: at(5), bpm: 100 },
          { timestamp: at(20), bpm: 140 },
          { timestamp: at(50), bpm: 160 },
        ],
        exercises: [{ exercise_id: benchId, sets: [{ set_index: 0, weight_kg: 50, reps: 5, is_completed: true }] }],
      },
    });
    // Shorten the workout to 30 minutes: the 50-minute sample no longer belongs to it.
    const res = await app.inject({
      method: "PUT",
      url: `/api/v1/workouts/${id}`,
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { end_time: at(30) },
    });
    expect(res.statusCode).toBe(200);
    const w = res.json().workout;
    expect(w.heart_rate_samples).toHaveLength(2);
    expect(w.max_heart_rate_bpm).toBe(140);
    expect(w.avg_heart_rate_bpm).toBe(120);
  });

  it("does not let another user edit it", async () => {
    const { id } = await logWorkout();
    const res = await app.inject({
      method: "PUT",
      url: `/api/v1/workouts/${id}`,
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { title: "Hijacked" },
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("routine cues", () => {
  it("stay out of the workout and survive a routine update", async () => {
    const auth = { authorization: `Bearer ${tokenB}` };
    const made = await app.inject({
      method: "POST",
      url: "/api/v1/routines",
      headers: auth,
      payload: {
        name: "Cue day",
        exercises: [
          {
            exercise_id: benchId,
            order_index: 0,
            notes: "Brace hard",
            sets: [{ set_index: 0, set_type: "normal", target_weight_kg: 80, target_reps: 6, target_reps_min: 6, target_reps_max: 8 }],
          },
        ],
      },
    });
    expect(made.statusCode).toBeLessThan(300);
    const list = async () =>
      (await app.inject({ method: "GET", url: "/api/v1/routines", headers: auth })).json().routines.find((r: { name: string }) => r.name === "Cue day");
    const routine = await list();

    const start = await app.inject({ method: "POST", url: "/api/v1/workouts/active", headers: auth, payload: { routine_id: routine.id } });
    const workout = start.json().workout;
    expect(workout.exercises[0].notes).toBeNull();

    const fin = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/active/${workout.id}/finish`,
      headers: auth,
      payload: {
        title: "Cue day",
        duration_seconds: 600,
        update_routine: true,
        exercises: [
          { exercise_id: benchId, notes: "Public remark", sets: [{ set_index: 0, set_type: "normal", weight_kg: 85, reps: 7, is_completed: true }] },
        ],
      },
    });
    expect(fin.statusCode).toBe(200);
    const after = await list();
    expect(after.exercises[0].notes).toBe("Brace hard");
    expect(after.exercises[0].sets[0]).toMatchObject({ target_weight_kg: 85, target_reps: 7, target_reps_min: 6, target_reps_max: 8 });

    const sum = await app.inject({ method: "GET", url: "/api/v1/workouts/analytics/summary?days=30", headers: auth });
    expect(sum.json().pr_count).toBe(sum.json().recent_prs.length);
  });
});

describe("records on feed posts", () => {
  it("names the records on the set that broke them, total volume on the exercise", async () => {
    const token = await register("prs");
    const auth = { authorization: `Bearer ${token}` };
    const start = await app.inject({ method: "POST", url: "/api/v1/workouts/active", headers: auth, payload: { title: "PR day" } });
    const set = (i: number, type: string, kg: number, reps: number) => ({
      set_index: i, set_type: type, weight_kg: kg, reps, is_completed: true,
    });
    const fin = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/active/${start.json().workout.id}/finish`,
      headers: auth,
      payload: {
        title: "PR day",
        duration_seconds: 1800,
        exercises: [{ exercise_id: benchId, sets: [set(0, "warmup", 60, 5), set(1, "normal", 100, 5), set(2, "normal", 80, 12)] }],
      },
    });
    expect(fin.statusCode).toBe(200);
    const feed = await app.inject({ method: "GET", url: "/api/v1/social/feed?scope=mine", headers: auth });
    const w = feed.json().posts[0].workout;
    const ex = w.exercises[0];
    const types = (l: Array<{ record_type: string }>) => l.map((p) => p.record_type).sort();
    expect(types(ex.sets[0].prs)).toEqual([]);
    expect(types(ex.sets[1].prs)).toEqual(["best_1rm", "heaviest_weight"]);
    expect(types(ex.sets[2].prs)).toEqual(["best_set_volume"]);
    expect(types(ex.prs)).toEqual(["best_session_volume"]);
    expect(w.pr_count).toBe(4);
  });
});
