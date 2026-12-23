import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises } from "../db/schema.js";

let app: FastifyInstance;
let tokenA = "";
let tokenB = "";
let benchId = "";
const stamp = Date.now();

async function register(tag: string) {
  const r = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `${tag}-${stamp}@anvil.local`, password: "StrongPassword123!", display_name: tag },
  });
  return r.json().token as string;
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
  tokenA = await register("notesa");
  tokenB = await register("notesb");
  const [bench] = await getDb().select().from(exercises).where(eq(exercises.slug, "barbell-bench-press")).limit(1);
  benchId = bench.id;
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

describe("private exercise notes", () => {
  it("saves, updates, clears, and never shows one user's note to another", async () => {
    const put = (token: string, note: string) =>
      app.inject({
        method: "PUT",
        url: `/api/v1/exercises/${benchId}/note`,
        headers: { authorization: `Bearer ${token}` },
        payload: { note },
      });
    const list = async (token: string) =>
      (await app.inject({ method: "GET", url: "/api/v1/exercises/notes", headers: { authorization: `Bearer ${token}` } })).json().notes;

    expect((await put(tokenA, "Seat on 4, pause on chest")).statusCode).toBe(200);
    expect((await put(tokenA, "Seat on 5")).statusCode).toBe(200);
    expect((await list(tokenA))[benchId]).toBe("Seat on 5");
    expect((await list(tokenB))[benchId]).toBeUndefined();

    expect((await put(tokenA, "   ")).statusCode).toBe(200);
    expect((await list(tokenA))[benchId]).toBeUndefined();
  });

  it("404s for an unknown exercise", async () => {
    const r = await app.inject({
      method: "PUT",
      url: "/api/v1/exercises/00000000-0000-0000-0000-000000000000/note",
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { note: "x" },
    });
    expect(r.statusCode).toBe(404);
  });
});
