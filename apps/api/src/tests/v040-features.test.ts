import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, inArray } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, routines, users, workoutPosts, workouts } from "../db/schema.js";

let app: FastifyInstance;
let userAToken = "";
let userAId = "";
let userBToken = "";
let userBId = "";
let benchId = "";
let squatId = "";
let routineId = "";

const stamp = Date.now();

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();

  const regA = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: {
      email: `v040-a-${stamp}@anvil.local`,
      password: "StrongPassword123!",
      display_name: "Anvil Athlete A",
    },
  });
  expect(regA.statusCode).toBe(201);
  userAToken = regA.json().token;
  userAId = regA.json().user.id;

  const regB = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: {
      email: `v040-b-${stamp}@anvil.local`,
      password: "StrongPassword123!",
      display_name: "Anvil Athlete B",
    },
  });
  expect(regB.statusCode).toBe(201);
  userBToken = regB.json().token;
  userBId = regB.json().user.id;

  const db = getDb();
  const exRows = await db.select().from(exercises).limit(5);
  expect(exRows.length).toBeGreaterThanOrEqual(2);
  benchId = exRows[0].id;
  squatId = exRows[1].id;

  const rRes = await app.inject({
    method: "POST",
    url: "/api/v1/routines",
    headers: { authorization: `Bearer ${userAToken}` },
    payload: {
      name: "Upper Power v040",
      exercises: [
        {
          exercise_id: benchId,
          order_index: 0,
          rest_seconds: 90,
          sets: [{ set_index: 0, set_type: "normal", target_weight_kg: 100, target_reps: 5 }],
        },
      ],
    },
  });
  expect(rRes.statusCode).toBe(201);
  routineId = rRes.json().routine.id;
});

afterAll(async () => {
  const db = getDb();
  const ids = [userAId, userBId].filter(Boolean);
  if (ids.length > 0) {
    await db.delete(workoutPosts).where(inArray(workoutPosts.userId, ids));
    await db.delete(workouts).where(inArray(workouts.userId, ids));
    await db.delete(routines).where(inArray(routines.userId, ids));
    await db.delete(users).where(inArray(users.id, ids));
  }
  await app.close();
  await closeDb();
});

describe("Anvil v0.4.0 Features", () => {
  it("reports version 0.4.x on /health, allows PUT/PATCH/DELETE CORS preflight, and supports PUT/POST day-type", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().version).toMatch(/^\d+\.\d+\.\d+$/);

    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const preflight = await app.inject({
        method: "OPTIONS",
        url: "/api/v1/nutrition/day-type",
        headers: {
          origin: "https://localhost",
          "access-control-request-method": method,
          "access-control-request-headers": "authorization,content-type",
        },
      });
      expect(preflight.statusCode).toBe(204);
      const allowed = String(preflight.headers["access-control-allow-methods"] ?? "").toUpperCase();
      expect(allowed).toContain(method);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const putDay = await app.inject({
      method: "PUT",
      url: "/api/v1/nutrition/day-type",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { date: todayStr, day_type: "rest" },
    });
    expect(putDay.statusCode).toBe(200);
    expect(putDay.json().day_type).toBe("rest");

    const postDay = await app.inject({
      method: "POST",
      url: "/api/v1/nutrition/day-type",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { date: todayStr, day_type: "training" },
    });
    expect(postDay.statusCode).toBe(200);
    expect(postDay.json().day_type).toBe("training");
  });

  it("auto-posts completed active workouts to the social feed with routine name, stats, HR telemetry & exercise timeline", async () => {
    const startRes = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/active",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { routine_id: routineId, title: "Heavy Upper Session" },
    });
    expect(startRes.statusCode).toBe(201);
    const activeId = startRes.json().workout.id;

    const baseMs = Date.now() - 30 * 60 * 1000;
    const t0 = new Date(baseMs).toISOString();
    const t1 = new Date(baseMs + 5 * 60 * 1000).toISOString();
    const t2 = new Date(baseMs + 12 * 60 * 1000).toISOString();
    const t3 = new Date(baseMs + 22 * 60 * 1000).toISOString();

    const finishRes = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/active/${activeId}/finish`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {
        title: "Heavy Upper Session",
        description: "Felt super explosive today!",
        start_time: t0,
        duration_seconds: 1800,
        wear_device_name: "Pixel Watch 3",
        active_calories_kcal: 285,
        heart_rate_samples: [
          { timestamp: t0, bpm: 98 },
          { timestamp: t1, bpm: 132 },
          { timestamp: t2, bpm: 156 },
          { timestamp: t3, bpm: 120 },
        ],
        exercises: [
          {
            exercise_id: benchId,
            order_index: 0,
            sets: [
              {
                set_index: 0,
                set_type: "normal",
                weight_kg: 100,
                reps: 5,
                is_completed: true,
                completed_at: t1,
              },
            ],
          },
          {
            exercise_id: squatId,
            order_index: 1,
            sets: [
              {
                set_index: 0,
                set_type: "normal",
                weight_kg: 140,
                reps: 5,
                is_completed: true,
                completed_at: t3,
              },
            ],
          },
        ],
      },
    });
    expect(finishRes.statusCode).toBe(200);
    const finishBody = finishRes.json();
    expect(finishBody.post_id).toBeTruthy();
    expect(finishBody.post_visibility).toBe("public");
    expect(finishBody.workout.avg_heart_rate_bpm).toBe(127);
    expect(finishBody.workout.max_heart_rate_bpm).toBe(156);
    expect(finishBody.workout.min_heart_rate_bpm).toBe(98);
    expect(finishBody.workout.active_calories_kcal).toBe(285);
    expect(finishBody.workout.wear_device_name).toBe("Pixel Watch 3");
    expect(finishBody.workout.routine_name).toBe("Upper Power v040");
    expect(finishBody.workout.exercise_timeline.length).toBe(2);

    // User B sees the auto-posted workout in Discover All feed with HR telemetry
    const feedRes = await app.inject({
      method: "GET",
      url: "/api/v1/social/feed?scope=all",
      headers: { authorization: `Bearer ${userBToken}` },
    });
    expect(feedRes.statusCode).toBe(200);
    const post = (feedRes.json().posts as Array<{
      id: string;
      caption: string;
      workout: {
        routine_name: string;
        avg_heart_rate_bpm: number;
        total_volume_kg: number;
        duration_seconds: number;
        exercise_timeline: unknown[];
        exercises: Array<{ sets: Array<{ set_type: string; weight_kg: number | null; reps: number | null }> }>;
      };
    }>).find((p) => p.id === finishBody.post_id);
    expect(post).toBeDefined();
    expect(post!.workout.routine_name).toBe("Upper Power v040");
    expect(post!.workout.avg_heart_rate_bpm).toBe(127);
    expect(post!.workout.duration_seconds).toBe(1800);
    expect(post!.workout.total_volume_kg).toBe(1200);
    expect(post!.workout.exercise_timeline.length).toBe(2);
    expect(post!.workout.exercises.every((e) => Array.isArray(e.sets) && e.sets.length > 0)).toBe(true);
    expect(post!.caption).toBe("Felt super explosive today!");
  });

  it("supports per-workout privacy toggle (PATCH /social/posts/:id) and rejects standalone non-workout posts", async () => {
    // Reject non-workout post
    const badPost = await app.inject({
      method: "POST",
      url: "/api/v1/social/posts",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {
        title: "Random status update",
        caption: "No workout attached",
        visibility: "public",
      },
    });
    expect(badPost.statusCode).toBe(400);

    // Finish a workout with is_private: true
    const startRes = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/active",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { title: "Secret Deload" },
    });
    const activeId = startRes.json().workout.id;
    const finRes = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/active/${activeId}/finish`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {
        title: "Secret Deload",
        duration_seconds: 900,
        is_private: true,
        exercises: [
          {
            exercise_id: benchId,
            order_index: 0,
            sets: [{ set_index: 0, set_type: "normal", weight_kg: 60, reps: 10, is_completed: true }],
          },
        ],
      },
    });
    expect(finRes.statusCode).toBe(200);
    const postId = finRes.json().post_id as string;
    expect(finRes.json().post_visibility).toBe("private");

    // User B cannot see private post
    const feedB1 = await app.inject({
      method: "GET",
      url: "/api/v1/social/feed?scope=all",
      headers: { authorization: `Bearer ${userBToken}` },
    });
    expect((feedB1.json().posts as Array<{ id: string }>).some((p) => p.id === postId)).toBe(false);

    // User A toggles post to public
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/api/v1/social/posts/${postId}`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { visibility: "public" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().post.visibility).toBe("public");

    // User B can now see it
    const feedB2 = await app.inject({
      method: "GET",
      url: "/api/v1/social/feed?scope=all",
      headers: { authorization: `Bearer ${userBToken}` },
    });
    expect((feedB2.json().posts as Array<{ id: string }>).some((p) => p.id === postId)).toBe(true);
  });

  it("locks profile & defaults new workouts to private when users.is_private is true", async () => {
    const upd = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { is_private: true },
    });
    expect(upd.statusCode).toBe(200);
    expect(upd.json().user.is_private).toBe(true);

    // Non-friend sees profile_locked: true and empty posts
    const profRes = await app.inject({
      method: "GET",
      url: `/api/v1/social/profile/${userAId}`,
      headers: { authorization: `Bearer ${userBToken}` },
    });
    expect(profRes.statusCode).toBe(200);
    expect(profRes.json().profile_locked).toBe(true);
    expect(profRes.json().posts).toEqual([]);

    // New workout defaults to private without specifying is_private
    const startRes = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/active",
      headers: { authorization: `Bearer ${userAToken}` },
      payload: { title: "Private Profile Session" },
    });
    const finRes = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/active/${startRes.json().workout.id}/finish`,
      headers: { authorization: `Bearer ${userAToken}` },
      payload: {
        title: "Private Profile Session",
        duration_seconds: 600,
        exercises: [
          {
            exercise_id: benchId,
            order_index: 0,
            sets: [{ set_index: 0, set_type: "normal", weight_kg: 80, reps: 8, is_completed: true }],
          },
        ],
      },
    });
    expect(finRes.statusCode).toBe(200);
    expect(finRes.json().post_visibility).toBe("private");

    // Reset back to public so nothing lingers
    await getDb().update(users).set({ isPrivate: false }).where(eq(users.id, userAId));
  });
});
