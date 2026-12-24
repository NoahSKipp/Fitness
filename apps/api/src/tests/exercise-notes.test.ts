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

describe("starting weights", () => {
  it("are private, and can be added to past sets exactly once", async () => {
    const auth = { authorization: `Bearer ${tokenA}` };
    const req = (method: "GET" | "PUT" | "POST", url: string, payload?: object) => app.inject({ method, url, headers: auth, payload });
    const start = await req("POST", "/api/v1/workouts/active", { title: "Legs" });
    const wid = start.json().workout.id;
    await req("POST", `/api/v1/workouts/active/${wid}/finish`, {
      title: "Legs",
      duration_seconds: 600,
      exercises: [
        {
          exercise_id: benchId,
          sets: [
            { set_index: 0, set_type: "warmup", weight_kg: 60, reps: 10, is_completed: true },
            { set_index: 1, set_type: "normal", weight_kg: 120, reps: 10, is_completed: true },
          ],
        },
      ],
    });
    const url = `/api/v1/exercises/${benchId}/load`;
    const body = { start_weight_kg: 46, plate_sides: 2, shift_past: true };
    const first = await req("PUT", url, body);
    expect(first.statusCode).toBe(200);
    expect(first.json().sets_shifted).toBe(2);
    expect((await req("PUT", url, body)).json().sets_shifted).toBe(0);

    const w = (await req("GET", "/api/v1/workouts")).json().workouts.find((x: { id: string }) => x.id === wid);
    expect(w.exercises[0].sets.map((s: { weight_kg: number }) => s.weight_kg)).toEqual([106, 166]);
    expect(w.total_volume_kg).toBe(1660);
    const detail = (await req("GET", `/api/v1/exercises/${benchId}`)).json();
    expect(detail.personal_records.heaviest_weight.value).toBe(166);

    expect((await req("GET", "/api/v1/exercises/loads")).json().loads[benchId]).toEqual({ start_weight_kg: 46, plate_sides: 2 });
    const other = await app.inject({ method: "GET", url: "/api/v1/exercises/loads", headers: { authorization: `Bearer ${tokenB}` } });
    expect(other.json().loads).toEqual({});

    // Clearing without shifting leaves history alone
    await req("PUT", url, { start_weight_kg: 0, plate_sides: 0 });
    expect((await req("GET", "/api/v1/exercises/loads")).json().loads).toEqual({});
    const again = (await req("GET", "/api/v1/workouts")).json().workouts.find((x: { id: string }) => x.id === wid);
    expect(again.total_volume_kg).toBe(1660);
  });
});
