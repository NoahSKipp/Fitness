import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { exercises, notifications, nutritionLogs, users, workoutExercises, workouts, workoutSets } from "../db/schema.js";
import { announceYearReview, longestWeekStreak, reviewSeason } from "../services/year-review.js";

let app: FastifyInstance;
let id = "";
let auth = { Authorization: "" };
let bench = "";

beforeAll(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  await app.ready();
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `yr-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: "yr" },
  });
  id = r.json().user.id;
  auth = { Authorization: `Bearer ${r.json().token}` };
  const [e] = await getDb()
    .insert(exercises)
    .values({ userId: id, slug: `yr-bench-${Date.now()}`, name: "Yr Bench", primaryMuscle: "chest", equipment: "barbell", isCustom: true })
    .returning();
  bench = e.id;
});
afterAll(async () => {
  // Workouts hold on to their exercises
  await getDb().delete(workouts).where(eq(workouts.userId, id));
  await getDb().delete(users).where(eq(users.id, id));
  await app.close();
  await closeDb();
});

async function train(start: string, weightKg: number) {
  const db = getDb();
  const [w] = await db
    .insert(workouts)
    .values({ userId: id, title: `Bench ${weightKg}`, status: "completed", startTime: new Date(start), durationSeconds: 3600, totalVolumeKg: weightKg * 10, totalSets: 2 })
    .returning();
  const [we] = await db.insert(workoutExercises).values({ workoutId: w.id, exerciseId: bench }).returning();
  await db.insert(workoutSets).values([
    { workoutExerciseId: we.id, setIndex: 0, setType: "warmup", weightKg: 200, reps: 1, isCompleted: true },
    { workoutExerciseId: we.id, setIndex: 1, weightKg, reps: 1, isCompleted: true },
    { workoutExerciseId: we.id, setIndex: 2, weightKg, reps: 1, isCompleted: false },
  ]);
}
const get = (url: string) => app.inject({ method: "GET", url: `/api/v1/analytics${url}`, headers: auth });

describe("year in review", () => {
  it("adds up one year in the athlete's own time zone", async () => {
    await train("2023-05-01T10:00:00Z", 60);
    expect((await get("/years/2023")).statusCode).toBe(404);
    // Already 2024 in Berlin, still 2023 in UTC
    await train("2023-12-31T23:30:00Z", 80);
    await train("2024-01-08T17:00:00Z", 90);
    await train("2024-01-15T17:00:00Z", 85);
    await train("2024-03-04T17:00:00Z", 100);
    await getDb().insert(nutritionLogs).values([
      { userId: id, loggedDate: "2024-02-01", mealSlot: "lunch", name: "Skyr", caloriesKcal: 200, proteinG: 30 },
      { userId: id, loggedDate: "2024-02-01", mealSlot: "dinner", name: "skyr ", caloriesKcal: 200, proteinG: 30 },
      { userId: id, loggedDate: "2025-01-01", mealSlot: "dinner", name: "Pizza", caloriesKcal: 900, proteinG: 30 },
    ]);

    const review = (await get("/years/2024?tz=Europe/Berlin")).json();
    expect(review).toMatchObject({
      workouts: 4, sets: 4, reps: 4, seconds: 14400, volume_kg: 3550, first_workout_date: "2023-05-01", total_workouts: 5,
      previous: { workouts: 1, volume_kg: 600 }, longest_week_streak: 3, muscles: { chest: 4 },
      exercises: [{ name: "Yr Bench", sets: 4, workouts: 4, best_kg: 100 }],
      best_gain: { from_kg: 80, to_kg: 100 }, biggest: { volume_kg: 1000, date: "2024-03-04" },
      nutrition: { days: 1, avg_kcal: 400, avg_protein_g: 60, foods: [{ name: "Skyr", times: 2 }] },
    });
    expect(review.weekdays).toEqual([4, 0, 0, 0, 0, 0, 0]);
    expect(review.hours[0]).toBe(1);
    expect(review.hours[18]).toBe(3);
    expect((await get("/years/2024?tz=nonsense")).json().workouts).toBe(3);
    expect((await get("/years?tz=Europe/Berlin")).json().years).toEqual([{ year: 2024, workouts: 4 }]);
  });

  it("knows the season and week streaks", () => {
    expect(reviewSeason(new Date("2026-12-14T12:00:00Z"))).toBeNull();
    expect(reviewSeason(new Date("2026-12-15T12:00:00Z"))).toBe(2026);
    expect(reviewSeason(new Date("2027-01-31T12:00:00Z"))).toBe(2026);
    expect(reviewSeason(new Date("2027-02-01T12:00:00Z"))).toBeNull();
    // Sunday and Monday are different weeks, also across the new year
    expect(longestWeekStreak(["2024-12-29", "2024-12-30", "2025-01-06", "2025-02-01"])).toBe(3);
  });

  it("announces the year once", async () => {
    const season = new Date("2024-12-20T12:00:00Z");
    await Promise.all([announceYearReview(id, season), announceYearReview(id, season)]);
    await announceYearReview(id, season);
    const rows = await getDb().select().from(notifications).where(eq(notifications.userId, id));
    expect(rows.filter((r) => r.type === "year_review").map((r) => r.year)).toEqual([2024]);
  });
});
