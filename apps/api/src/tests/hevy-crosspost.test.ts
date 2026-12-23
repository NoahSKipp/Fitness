import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, workoutPosts, workouts } from "../db/schema.js";
import { crosspostWorkoutToHevy, getHevySettings, saveHevySettings } from "../services/hevy-crosspost.js";

let app: FastifyInstance;
let token = "";
let userId = "";
let benchId = "";
let benchName = "";
let customId = "";
const stamp = Date.now();

interface Call {
  url: string;
  method: string;
  body: string | null;
  type: string | null;
}

function fakeHevy(opts: { templates?: Array<{ id: string; title: string }> } = {}) {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const method = init?.method ?? "GET";
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers["api-key"]).toBe("test-hevy-key-123456");
    let body: string | null = null;
    if (typeof init?.body === "string") body = init.body;
    else if (init?.body) body = `binary:${(init.body as Uint8Array).length}`;
    calls.push({ url: u, method, body, type: headers["content-type"] ?? null });
    const json = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    if (u.includes("/v1/exercise_templates?")) {
      return json({ page: 1, page_count: 1, exercise_templates: opts.templates ?? [] });
    }
    // Hevy really answers this one with a bare, non-JSON id.
    if (u.endsWith("/v1/exercise_templates") && method === "POST") return new Response("CUSTOM1", { status: 200 });
    if (u.endsWith("/v1/workouts") && method === "POST") return json({ workout: [{ id: "HEVY-W1" }] }, 201);
    if (u.includes("/images")) return json({}, 201);
    if (u.includes("/v1/workouts/HEVY-W1") && method === "PUT") return json({ workout: [{ id: "HEVY-W1" }] });
    return json({ error: "unexpected" }, 500);
  }) as unknown as typeof fetch;
  return { f, calls };
}

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
  const reg = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { email: `hevyx-${stamp}@anvil.local`, password: "StrongPassword123!", display_name: "Hevy X" },
  });
  expect(reg.statusCode).toBe(201);
  token = reg.json().token;
  userId = reg.json().user.id;
  const db = getDb();
  const [bench] = await db.select().from(exercises).where(eq(exercises.slug, "barbell-bench-press")).limit(1);
  benchId = bench.id;
  benchName = bench.name;
  const [other] = await db.select().from(exercises).where(eq(exercises.slug, "dead-bug")).limit(1);
  customId = other.id;
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

async function finishWorkout() {
  const start = await app.inject({
    method: "POST",
    url: "/api/v1/workouts/active",
    headers: { authorization: `Bearer ${token}` },
    payload: { title: "Push" },
  });
  const id = start.json().workout.id as string;
  const photo = `data:image/jpeg;base64,${Buffer.from("fakejpegbytes").toString("base64")}`;
  const fin = await app.inject({
    method: "POST",
    url: `/api/v1/workouts/active/${id}/finish`,
    headers: { authorization: `Bearer ${token}` },
    payload: {
      title: "Push",
      description: "Good session",
      gym: "Iron Works",
      photo_url: photo,
      duration_seconds: 1800,
      exercises: [
        {
          exercise_id: benchId,
          notes: "Paused reps",
          sets: [
            { set_index: 0, set_type: "warmup", weight_kg: 40, reps: 10, is_completed: true },
            { set_index: 1, set_type: "normal", weight_kg: 100, reps: 5, rpe: 8.2, is_completed: true },
            { set_index: 2, set_type: "normal", weight_kg: 100, reps: 5, is_completed: false },
          ],
        },
        {
          exercise_id: customId,
          sets: [{ set_index: 0, set_type: "normal", reps: 12, is_completed: true }],
        },
      ],
    },
  });
  expect(fin.statusCode).toBe(200);
  return { id, finish: fin.json() };
}

describe("Hevy crosspost", () => {
  it("stores the key encrypted and never returns it", async () => {
    const db = getDb();
    await saveHevySettings(db, userId, { apiKey: "test-hevy-key-123456", enabled: true });
    const s = await getHevySettings(db, userId);
    expect(s.enabled).toBe(true);
    expect(s.apiKey).toBe("test-hevy-key-123456");

    const res = await app.inject({ method: "GET", url: "/api/v1/settings/hevy", headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ enabled: true, has_key: true, key_preview: "••••3456" });
  });

  it("sends the whole workout: sets, notes, privacy, gym and photo", async () => {
    const { id, finish } = await finishWorkout();
    // The real finish call had no fake fetch (and a fake key), so it failed gracefully:
    expect(finish.hevy.status).toBe("failed");
    expect(finish.workout.hevy_sync_status).toBe("failed");

    const { f, calls } = fakeHevy({ templates: [{ id: "T-BENCH", title: "Bench Press (Barbell)" }] });
    const result = await crosspostWorkoutToHevy(getDb(), userId, id, {}, f);
    expect(result).toMatchObject({ status: "synced", hevy_workout_id: "HEVY-W1" });

    const post = calls.find((c) => c.method === "POST" && c.url.endsWith("/v1/workouts"))!;
    const body = JSON.parse(post.body!).workout;
    expect(body.title).toBe("Push");
    expect(body.description).toBe("Good session\n\n📍 Iron Works");
    expect(body.is_private).toBe(false);
    expect(body.exercises).toHaveLength(2);
    expect(body.exercises[0]).toMatchObject({ exercise_template_id: "T-BENCH", pinned_notes: [{ content: "Paused reps" }] });
    expect(body.exercises[0].sets).toHaveLength(2); // unfinished set is skipped
    expect(body.exercises[0].sets[0]).toMatchObject({ type: "warmup", weight_kg: 40, reps: 10 });
    expect(body.exercises[0].sets[1].rpe).toBe(8);
    expect(body.exercises[1].exercise_template_id).toBe("CUSTOM1"); // created as a custom Hevy exercise
    expect(benchName.length).toBeGreaterThan(0);

    const image = calls.find((c) => c.url.includes("/images"))!;
    expect(image.url).toContain("/v1/workouts/HEVY-W1/images");
    expect(image.type).toBe("image/jpeg");

    const [row] = await getDb().select().from(workouts).where(eq(workouts.id, id));
    expect(row.hevyWorkoutId).toBe("HEVY-W1");
    expect(row.hevySyncStatus).toBe("synced");

    // A second run updates the existing Hevy workout and does not re-upload the photo.
    const again = fakeHevy({ templates: [{ id: "T-BENCH", title: "Bench Press (Barbell)" }] });
    const r2 = await crosspostWorkoutToHevy(getDb(), userId, id, {}, again.f);
    expect(r2.status).toBe("synced");
    expect(again.calls.some((c) => c.method === "PUT" && c.url.endsWith("/v1/workouts/HEVY-W1"))).toBe(true);
    expect(again.calls.some((c) => c.url.includes("/images"))).toBe(false);
  });

  it("marks private workouts private and skips everything when disabled", async () => {
    const { id } = await finishWorkout();
    await getDb().update(workoutPosts).set({ visibility: "private" }).where(eq(workoutPosts.workoutId, id));
    const { f, calls } = fakeHevy({ templates: [{ id: "T-BENCH", title: "Bench Press (Barbell)" }] });
    await crosspostWorkoutToHevy(getDb(), userId, id, {}, f);
    const post = calls.find((c) => c.method === "POST" && c.url.endsWith("/v1/workouts"))!;
    expect(JSON.parse(post.body!).workout.is_private).toBe(true);

    await saveHevySettings(getDb(), userId, { enabled: false });
    const off = fakeHevy();
    const { id: id2 } = await finishWorkout();
    const r = await crosspostWorkoutToHevy(getDb(), userId, id2, {}, off.f);
    expect(r.status).toBe("skipped");
    expect(off.calls).toHaveLength(0);
  });
});
