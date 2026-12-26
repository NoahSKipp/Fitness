import { afterAll, beforeAll, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { addDaysIsoDate } from "@anvil/shared";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { users } from "../db/schema.js";
import { localDay, localToday, startOfDay } from "../services/local-day.js";

let app: FastifyInstance;
let id = "";
let auth: Record<string, string>;
const call = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
  app.inject({ method, url: `/api/v1${url}`, headers: auth, ...(payload ? { payload } : {}) });

beforeAll(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `zone-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: "zone" },
  });
  id = r.json().user.id;
  auth = { Authorization: `Bearer ${r.json().token}` };
});
afterAll(async () => {
  await getDb().delete(users).where(eq(users.id, id));
  await app.close();
  await closeDb();
});

it("knows the local date and when it begins", () => {
  const evening = new Date("2026-12-26T02:00:00Z");
  expect(localDay(evening, "America/Bogota")).toBe("2026-12-25");
  expect(localDay(evening, "Europe/Berlin")).toBe("2026-12-26");
  expect(localDay(evening, "nonsense")).toBe("2026-12-26");
  expect(startOfDay("2026-12-25", "America/Bogota").toISOString()).toBe("2026-12-25T05:00:00.000Z");
  expect(startOfDay("2026-07-01", "Europe/Berlin").toISOString()).toBe("2026-06-30T22:00:00.000Z");
  expect(startOfDay("2026-12-25", "Pacific/Kiritimati").toISOString()).toBe("2026-12-24T10:00:00.000Z");
});

it("answers with today where the user is", async () => {
  for (const timezone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
    await call("PATCH", "/auth/me", { timezone });
    const today = localToday(timezone);
    expect((await call("GET", "/nutrition/logs")).json().from).toBe(today);
    expect((await call("GET", "/workouts/analytics/summary?days=7")).json().end_date).toBe(today);
    expect((await call("GET", "/analytics/unified?days=7")).json().end_date).toBe(today);
  }
});

it("keeps a workout on the day it took place, also after flying home", async () => {
  await call("PATCH", "/auth/me", { timezone: "America/Bogota" });
  const exercise = (await call("GET", "/exercises?q=bench")).json().exercises[0].id;
  const day = addDaysIsoDate(localToday("America/Bogota"), -3);
  const nine = new Date(`${addDaysIsoDate(day, 1)}T02:00:00Z`); // 9 PM in Bogota
  const made = await call("POST", "/workouts", {
    title: "Evening",
    start_time: new Date(nine.getTime() - 3600_000).toISOString(),
    end_time: nine.toISOString(),
    exercises: [{ exercise_id: exercise, order_index: 0, sets: [{ set_index: 0, set_type: "normal", weight_kg: 60, reps: 5, is_completed: true }] }],
  });
  expect(made.statusCode).toBe(201);
  const challenge = { title: "One day", metric: "workouts", start_date: day, end_date: day };
  await call("POST", "/challenges", challenge);
  await call("PUT", "/nutrition/goals", { target_mode: "split", goals: [] });

  for (const timezone of ["America/Bogota", "Europe/Berlin"]) {
    await call("PATCH", "/auth/me", { timezone });
    const summary = (await call("GET", "/workouts/analytics/summary?days=30")).json();
    const active = (list: Array<{ date: string; workout_count: number }>) => list.filter((d) => d.workout_count > 0).map((d) => d.date);
    expect(active(summary.calendar_activity)).toEqual([day]);
    expect(summary.first_workout_date).toBe(day);
    expect(summary.volume_series[0].date).toBe(day);
    const muscles = (await call("GET", `/workouts/analytics/muscle-days?days=1&end=${day}&details=1`)).json();
    expect(muscles.entries).toMatchObject([{ date: day, sets: 1 }]);
    const unified = (await call("GET", "/analytics/unified?days=30")).json().timeline as Array<{ date: string; workout_volume_kg: number | null }>;
    expect(unified.filter((d) => d.workout_volume_kg).map((d) => d.date)).toEqual([day]);
    expect((await call("GET", "/challenges")).json().challenges[0].standings[0].score).toBe(1);
  }

  // Saved again without new times: it stays where it was. New times are those of where the user is.
  const workout = made.json().workout;
  expect(workout.time_zone).toBe("America/Bogota");
  const same = await call("PUT", `/workouts/${workout.id}`, { title: "Same", start_time: workout.start_time, end_time: workout.end_time });
  expect(same.json().workout.time_zone).toBe("America/Bogota");
  const later = new Date(Date.parse(workout.start_time) + 600_000).toISOString();
  const moved = await call("PUT", `/workouts/${workout.id}`, { start_time: later, end_time: workout.end_time });
  expect(moved.json().workout.time_zone).toBe("Europe/Berlin");
});

it("moves a food entry to another day", async () => {
  const logged = await call("POST", "/nutrition/logs", {
    logged_date: "2026-12-26", meal_slot: "dinner", entry_type: "quick_add", name: "Arepa", quantity: 1, serving_size: 1, serving_unit: "serving",
    calories_kcal: 300, protein_g: 8, carbs_g: 40, fat_g: 10,
  });
  const entry = (await call("GET", "/nutrition/logs?from=2026-12-26")).json().entries[0];
  expect(logged.statusCode).toBe(201);
  const changed = await call("PATCH", `/nutrition/logs/${entry.id}`, { logged_date: "2026-12-25" });
  expect(changed.json().entry).toMatchObject({ logged_date: "2026-12-25", calories_kcal: 300 });
  expect((await call("GET", "/nutrition/logs?from=2026-12-26")).json().entries).toHaveLength(0);
});
