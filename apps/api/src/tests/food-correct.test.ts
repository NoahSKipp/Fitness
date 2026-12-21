import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { foods, users } from "../db/schema.js";

let app: FastifyInstance;
const userIds: string[] = [];
let sharedId = "";
const barcode = "4099200123456";

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
  const [row] = await getDb()
    .insert(foods)
    .values({ source: "openfoodfacts", name: "Test Bar", barcode, servingSize: 300, servingUnit: "g", caloriesKcal: 1200 })
    .returning();
  sharedId = row.id;
});
afterAll(async () => {
  const db = getDb();
  await db.delete(foods).where(eq(foods.barcode, barcode));
  for (const id of userIds) await db.delete(users).where(eq(users.id, id));
  await app.close();
  await closeDb();
});

async function reg(tag: string) {
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `fc-${tag}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: tag },
  });
  userIds.push(r.json().user.id);
  return { Authorization: `Bearer ${r.json().token}` };
}

describe("food correction", () => {
  it("saves a personal corrected copy that wins by barcode, leaving the shared row alone", async () => {
    const a = await reg("a");
    const b = await reg("b");
    const body = { serving_size: 30, serving_unit: "g", calories_kcal: 120, protein_g: 2, carbs_g: 20, fat_g: 3 };
    const res = await app.inject({ method: "POST", url: `/api/v1/foods/${sharedId}/correct`, headers: a, payload: body });
    expect(res.statusCode).toBe(201);
    expect(res.json().copied).toBe(true);
    expect(res.json().food.serving_size).toBe(30);

    const mine = await app.inject({ method: "GET", url: `/api/v1/foods/barcode/${barcode}`, headers: a });
    expect(mine.json().food.serving_size).toBe(30);
    const other = await app.inject({ method: "GET", url: `/api/v1/foods/barcode/${barcode}`, headers: b });
    expect(other.json().food.serving_size).toBe(300);

    // Correcting again updates the same copy
    const again = await app.inject({ method: "POST", url: `/api/v1/foods/${sharedId}/correct`, headers: a, payload: { ...body, serving_size: 40 } });
    expect(again.json().food.id).toBe(res.json().food.id);
    expect(again.json().food.serving_size).toBe(40);
  });
});
