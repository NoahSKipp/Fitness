import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { todayIsoDate } from "@anvil/shared";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { friendships, users } from "../db/schema.js";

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
    payload: { email: `fn-${tag}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: tag },
  });
  ids.push(r.json().user.id);
  return { id: r.json().user.id as string, auth: { Authorization: `Bearer ${r.json().token}` } };
}

describe("friends' nutrition", () => {
  it("is shared with friends by default, and hidden once switched off", async () => {
    const a = await reg("a");
    const b = await reg("b");
    expect((await app.inject({ method: "GET", url: "/api/v1/auth/me", headers: b.auth })).json().user.share_nutrition).toBe(true);
    await getDb().insert(friendships).values({ requesterId: a.id, addresseeId: b.id, status: "accepted" });

    await app.inject({
      method: "POST",
      url: "/api/v1/nutrition/logs",
      headers: b.auth,
      payload: {
        logged_date: todayIsoDate(),
        meal_slot: "lunch",
        entry_type: "quick_add",
        name: "Pasta",
        calories_kcal: 600,
        protein_g: 20,
        carbs_g: 90,
        fat_g: 12,
      },
    });

    // Following alone is not enough; b has to follow back
    expect((await app.inject({ method: "GET", url: `/api/v1/nutrition/friends/${b.id}`, headers: a.auth })).statusCode).toBe(403);
    await getDb().insert(friendships).values({ requesterId: b.id, addresseeId: a.id, status: "accepted" });
    expect((await app.inject({ method: "GET", url: `/api/v1/nutrition/friends/${b.id}`, headers: a.auth })).statusCode).toBe(200);

    await app.inject({ method: "PATCH", url: "/api/v1/auth/me", headers: b.auth, payload: { share_nutrition: false } });
    const denied = await app.inject({ method: "GET", url: `/api/v1/nutrition/friends/${b.id}`, headers: a.auth });
    expect(denied.statusCode).toBe(403);
    expect((await app.inject({ method: "GET", url: "/api/v1/nutrition/friends", headers: a.auth })).json().friends).toHaveLength(0);

    const opt = await app.inject({ method: "PATCH", url: "/api/v1/auth/me", headers: b.auth, payload: { share_nutrition: true } });
    expect(opt.json().user.share_nutrition).toBe(true);

    const list = await app.inject({ method: "GET", url: "/api/v1/nutrition/friends", headers: a.auth });
    expect(list.json().friends).toHaveLength(1);
    expect(list.json().friends[0].totals.calories_kcal).toBe(600);

    const detail = await app.inject({ method: "GET", url: `/api/v1/nutrition/friends/${b.id}`, headers: a.auth });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().meals.lunch[0].name).toBe("Pasta");

    // a stranger still can't see it
    const c = await reg("c");
    expect((await app.inject({ method: "GET", url: `/api/v1/nutrition/friends/${b.id}`, headers: c.auth })).statusCode).toBe(403);
  });
});
