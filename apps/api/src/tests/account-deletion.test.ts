import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, users, workouts } from "../db/schema.js";

let app: FastifyInstance;
const email = `delete-me-${Date.now()}@anvil.local`;
const password = "StrongPassword123!";
let token = "";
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

describe("DELETE /api/v1/auth/me (account deletion)", () => {
  it("removes the account together with workouts and custom exercises", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email, password, display_name: "Delete Me" },
    });
    expect(reg.statusCode).toBe(201);
    token = reg.json().token;
    userId = reg.json().user.id;
    const auth = { Authorization: `Bearer ${token}` };

    // A custom exercise used in a workout exercises the RESTRICT foreign key path.
    const custom = await app.inject({
      method: "POST",
      url: "/api/v1/exercises",
      headers: auth,
      payload: {
        name: "Deletion Test Press",
        primary_muscle: "chest",
        equipment: "machine",
        tracking_type: "weight_reps",
      },
    });
    expect(custom.statusCode).toBe(201);
    const exerciseId = custom.json().exercise?.id ?? custom.json().id;
    expect(exerciseId).toBeTruthy();

    const started = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/active",
      headers: auth,
      payload: { title: "Doomed workout" },
    });
    expect(started.statusCode).toBeLessThan(300);

    const manual = await app.inject({
      method: "POST",
      url: "/api/v1/workouts",
      headers: auth,
      payload: {
        title: "Logged with custom exercise",
        start_time: new Date(Date.now() - 3600_000).toISOString(),
        end_time: new Date().toISOString(),
        exercises: [
          {
            exercise_id: exerciseId,
            order_index: 0,
            sets: [{ set_index: 0, set_type: "normal", weight_kg: 50, reps: 10, is_completed: true }],
          },
        ],
      },
    });
    expect(manual.statusCode).toBeLessThan(300);

    // Wrong password and missing confirmation are rejected
    const wrongPw = await app.inject({
      method: "DELETE",
      url: "/api/v1/auth/me",
      headers: auth,
      payload: { confirm: "DELETE", password: "nope-nope-nope" },
    });
    expect(wrongPw.statusCode).toBe(403);
    const noConfirm = await app.inject({
      method: "DELETE",
      url: "/api/v1/auth/me",
      headers: auth,
      payload: { confirm: "yes", password },
    });
    expect(noConfirm.statusCode).toBe(400);
    expect((await getDb().select().from(users).where(eq(users.id, userId))).length).toBe(1);

    const ok = await app.inject({
      method: "DELETE",
      url: "/api/v1/auth/me",
      headers: auth,
      payload: { confirm: "DELETE", password },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true });

    const db = getDb();
    expect((await db.select().from(users).where(eq(users.id, userId))).length).toBe(0);
    expect((await db.select().from(workouts).where(eq(workouts.userId, userId))).length).toBe(0);
    expect((await db.select().from(exercises).where(eq(exercises.userId, userId))).length).toBe(0);

    const afterMe = await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: auth });
    expect([401, 404]).toContain(afterMe.statusCode);
  });
});
