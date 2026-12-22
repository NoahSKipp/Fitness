import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { rankFor, rankThresholds } from "@anvil/shared";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, users, workoutExercises, workoutSets, workouts } from "../db/schema.js";

let app: FastifyInstance;
let userId = "";

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
});
afterAll(async () => {
  if (userId) {
    await getDb().delete(workouts).where(eq(workouts.userId, userId));
    await getDb().delete(users).where(eq(users.id, userId));
  }
  await app.close();
  await closeDb();
});

describe("strength ranks", () => {
  it("maps ratio to tiers and progress", () => {
    expect(rankFor("bench", "male", 80, 20).tier).toBeNull();
    expect(rankFor("bench", "male", 80, 80).tier).toBe("silver");
    const r = rankFor("squat", "male", 80, 150);
    expect(r.tier).toBe("platinum");
    expect(r.next_tier).toBe("diamond");
    expect(r.progress).toBeGreaterThan(0);
    expect(rankFor("deadlift", "male", 80, 400).tier).toBe("champion");
    expect(rankThresholds("bench", "female")[0]).toBeLessThan(rankThresholds("bench", "male")[0]);
  });

  it("needs sex and bodyweight, then reports lifts; badge selection persists", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: `rank-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: "Ranker" },
    });
    expect(reg.statusCode).toBe(201);
    userId = reg.json().user.id;
    const auth = { Authorization: `Bearer ${reg.json().token}` };

    const first = await app.inject({ method: "GET", url: "/api/v1/ranks", headers: auth });
    expect(first.statusCode).toBe(200);
    expect(first.json().needs).toEqual(["sex", "bodyweight"]);

    const patch = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: auth,
      payload: { sex: "male", profile_badges: ["squat", "bench"] },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().user.profile_badges).toEqual(["squat", "bench"]);
    await app.inject({
      method: "POST",
      url: "/api/v1/metrics/body",
      headers: auth,
      payload: { recorded_date: "2026-01-01", weight_kg: 80 },
    });
    const second = await app.inject({ method: "GET", url: "/api/v1/ranks", headers: auth });
    expect(second.json().needs).toEqual([]);
    expect(second.json().lifts).toHaveLength(5);
    expect(second.json().selected).toEqual(["squat", "bench"]);

    const prof = await app.inject({ method: "GET", url: `/api/v1/social/profile/${userId}`, headers: auth });
    expect(prof.statusCode).toBe(200);
    expect(prof.json().badges).toEqual([]);

    const bad = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: auth,
      payload: { profile_badges: ["squat", "bench", "ohp", "row"] },
    });
    expect(bad.statusCode).toBe(400);

    // Imported history (no personal records, custom exercise name) still counts
    const db = getDb();
    const [ex] = await db
      .insert(exercises)
      .values({ userId, slug: `kniebeuge-${Date.now()}`, name: "Kniebeuge (Langhantel)", primaryMuscle: "quads", equipment: "barbell", isCustom: true })
      .returning();
    const [w] = await db.insert(workouts).values({ userId, title: "Imported", status: "completed" }).returning();
    const [we] = await db.insert(workoutExercises).values({ workoutId: w.id, exerciseId: ex.id }).returning();
    await db.insert(workoutSets).values([
      { workoutExerciseId: we.id, setIndex: 0, weightKg: 140, reps: 5, isCompleted: true, estimated1rmKg: 163 },
      { workoutExerciseId: we.id, setIndex: 1, weightKg: 100, reps: 20, isCompleted: true, estimated1rmKg: 300 },
    ]);
    const third = await app.inject({ method: "GET", url: "/api/v1/ranks", headers: auth });
    const squat = third.json().lifts.find((l: { lift: string }) => l.lift === "squat");
    expect(squat.best_1rm_kg).toBe(163); // 20-rep set ignored
  });
});

import { liftForName } from "../services/ranks.js";
describe("lift name matching", () => {
  it("accepts mixed EN/DE import names and rejects variants", () => {
    expect(liftForName("Squat (Langhantel)")).toBe("squat");
    expect(liftForName("Vorgebeugtes Rudern (Langhantel)")).toBe("row");
    expect(liftForName("Kreuzheben (Langhantel)")).toBe("deadlift");
    expect(liftForName("Bankdrücken (Langhantel)")).toBe("bench");
    expect(liftForName("Schulterdrücken (Langhantel)")).toBe("ohp");
    expect(liftForName("Front Squat (Barbell)")).toBeNull();
    expect(liftForName("Bankdrücken (Kurzhantel)")).toBeNull();
    expect(liftForName("Rumänisches Kreuzheben (Langhantel)")).toBeNull();
    expect(liftForName("Seated Row (Cable)")).toBeNull();
    expect(liftForName("Shoulder Press (Machine Plates)")).toBeNull();
    expect(liftForName("Shoulder Press (Plate Loaded)")).toBeNull();
    expect(liftForName("Chest Press Bench Press (Lever)")).toBeNull();
    expect(liftForName("Overhead Press (Barbell)")).toBe("ohp");
    expect(liftForName("Squat")).toBe("squat");
    expect(liftForName("Incline Bench Press (Barbell)")).toBeNull();
  });
});
