import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { serverSettings, users } from "../db/schema.js";

let app: FastifyInstance;
const ids: string[] = [];
beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
});
afterAll(async () => {
  await getDb().delete(serverSettings).where(eq(serverSettings.key, "food_providers"));
  for (const id of ids) await getDb().delete(users).where(eq(users.id, id));
  await app.close();
  await closeDb();
});
async function reg(tag: string, admin: boolean) {
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `fp-${tag}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: tag },
  });
  const id = r.json().user.id as string;
  ids.push(id);
  if (admin) await getDb().update(users).set({ isAdmin: true }).where(eq(users.id, id));
  return { id, auth: { Authorization: `Bearer ${r.json().token}` } };
}

describe("admin food providers", () => {
  it("is admin-only, stores keys encrypted and never returns secrets", async () => {
    const user = await reg("u", false);
    const admin = await reg("a", true);
    expect((await app.inject({ method: "GET", url: "/api/v1/admin/food-databases/providers", headers: user.auth })).statusCode).toBe(403);
    expect((await app.inject({ method: "PUT", url: "/api/v1/admin/food-databases/providers", headers: user.auth, payload: {} })).statusCode).toBe(403);

    const put = await app.inject({
      method: "PUT",
      url: "/api/v1/admin/food-databases/providers",
      headers: admin.auth,
      payload: { fatsecret: { enabled: true, client_id: "cid123", client_secret: "super-secret-value" }, usda: { api_key: "usda-key-9999" } },
    });
    expect(put.statusCode).toBe(200);
    const body = put.json();
    expect(JSON.stringify(body)).not.toContain("super-secret-value");
    expect(JSON.stringify(body)).not.toContain("usda-key-9999");
    expect(body.fatsecret).toMatchObject({ enabled: true, active: true, client_id: "cid123", has_secret: true });
    expect(body.usda.has_own_key).toBe(true);

    const [row] = await getDb().select().from(serverSettings).where(eq(serverSettings.key, "food_providers"));
    expect(JSON.stringify(row.value)).not.toContain("super-secret-value");

    const off = await app.inject({ method: "PUT", url: "/api/v1/admin/food-databases/providers", headers: admin.auth, payload: { fatsecret: { clear: true } } });
    expect(off.json().fatsecret).toMatchObject({ enabled: false, has_secret: false });
  });
});
