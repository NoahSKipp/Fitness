import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { users } from "../db/schema.js";

let app: FastifyInstance;
let userId = "";
beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
});
afterAll(async () => {
  if (userId) await getDb().delete(users).where(eq(users.id, userId));
  await app.close();
  await closeDb();
});

describe("Health Connect heart rate + watch workouts", () => {
  it("stores avg/max HR and accepts a watch run with HR as a workout", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: `hr-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: "Watch" },
    });
    userId = reg.json().user.id;
    const auth = { Authorization: `Bearer ${reg.json().token}` };
    const today = new Date().toISOString().slice(0, 10);

    const sync = await app.inject({
      method: "POST",
      url: "/api/v1/health-connect/sync",
      headers: auth,
      payload: { days: [{ date: today, steps: 9000, avg_heart_rate_bpm: 72, max_heart_rate_bpm: 161, resting_heart_rate_bpm: 55 }] },
    });
    expect(sync.statusCode).toBe(200);
    const sum = await app.inject({ method: "GET", url: "/api/v1/health-connect/summary?days=7", headers: auth });
    expect(sum.json().today.avg_heart_rate_bpm).toBe(72);
    expect(sum.json().today.max_heart_rate_bpm).toBe(161);

    for (const slug of ["outdoor-run", "walking", "outdoor-cycling", "hiking", "swimming", "other-activity"]) {
      const res = await app.inject({
        method: "POST",
        url: "/api/v1/workouts",
        headers: auth,
        payload: {
          title: "Morning Run",
          start_time: new Date(Date.now() - 3600_000).toISOString(),
          end_time: new Date().toISOString(),
          duration_seconds: 1800,
          visibility: "private",
          avg_heart_rate_bpm: 148,
          max_heart_rate_bpm: 171,
          active_calories_kcal: 320,
          exercises: [{ exercise_slug: slug, sets: [{ distance_km: 5.2, duration_seconds: 1800 }] }],
        },
      });
      expect(res.statusCode, slug).toBe(201);
    }
  });
});
