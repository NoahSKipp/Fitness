import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { rankFor, rankThresholds } from "@anvil/shared";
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
  });
});
