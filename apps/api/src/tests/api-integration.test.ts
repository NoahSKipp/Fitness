import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { users } from "../db/schema.js";
import { setAiTransportForTests } from "../services/ai-meal-parser.js";
import { todayIsoDate } from "@anvil/shared";

let app: FastifyInstance;
const testEmail = `test-${Date.now()}@anvil.local`;
let jwtToken = "";
let userId = "";
let nutReadKey = "";
let coachKey = "";
let fullKey = "";
let createdRoutineId = "";
let benchId = "";
let rowId = "";
let pushupId = "";

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
});

afterAll(async () => {
  setAiTransportForTests(null);
  if (userId) {
    await getDb().delete(users).where(eq(users.id, userId));
  }
  await app.close();
  await closeDb();
});

describe("Anvil API Integration", () => {
  it("exposes /health and valid OpenAPI 3.1.0 specification + Scalar docs", async () => {
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ status: "ok", db: "connected" });

    const openapi = await app.inject({ method: "GET", url: "/api/openapi.json" });
    expect(openapi.statusCode).toBe(200);
    const spec = openapi.json();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/v1/routines/"]).toBeDefined();
    expect(spec.paths["/api/v1/nutrition/logs"]).toBeDefined();
    expect(spec.paths["/api/v1/workouts/analytics/summary"]).toBeDefined();
    expect(spec.paths["/api/v1/workouts/import/hevy"]).toBeDefined();
    expect(spec.paths["/api/v1/workouts/export/hevy"]).toBeDefined();
    expect(spec.paths["/api/v1/workouts/{id}/to-routine"]).toBeDefined();
    expect(spec.paths["/api/v1/metrics/body"]).toBeDefined();

    const docs = await app.inject({ method: "GET", url: "/api/docs/" });
    expect([200, 302]).toContain(docs.statusCode);
  });

  it("registers user, logs in, and creates scoped API keys", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: {
        email: testEmail,
        password: "StrongPassword123!",
        display_name: "Test Athlete",
      },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = reg.json();
    jwtToken = regBody.token;
    userId = regBody.user.id;
    expect(regBody.user.weight_unit).toBe("kg");

    // Create nutrition:read-only key
    const k1 = await app.inject({
      method: "POST",
      url: "/api/v1/api-keys",
      headers: { Authorization: `Bearer ${jwtToken}` },
      payload: { name: "Nutrition Reader", scopes: ["nutrition:read"] },
    });
    expect(k1.statusCode).toBe(201);
    nutReadKey = k1.json().key;
    expect(nutReadKey.startsWith("anv_")).toBe(true);

    // Create AI coach key (routines:write + workouts:read + analytics:read + nutrition:read)
    const k2 = await app.inject({
      method: "POST",
      url: "/api/v1/api-keys",
      headers: { Authorization: `Bearer ${jwtToken}` },
      payload: {
        name: "AI Coach",
        scopes: ["routines:write", "workouts:read", "analytics:read", "nutrition:read"],
      },
    });
    expect(k2.statusCode).toBe(201);
    coachKey = k2.json().key;

    // Create full automation key
    const k3 = await app.inject({
      method: "POST",
      url: "/api/v1/api-keys",
      headers: { Authorization: `Bearer ${jwtToken}` },
      payload: {
        name: "Full Key",
        scopes: [
          "nutrition:read",
          "nutrition:write",
          "workouts:read",
          "workouts:write",
          "routines:read",
          "routines:write",
          "analytics:read",
          "metrics:read",
          "metrics:write",
        ],
      },
    });
    expect(k3.statusCode).toBe(201);
    fullKey = k3.json().key;
  });

  it("enforces API key scopes strictly", async () => {
    const unauth = await app.inject({ method: "GET", url: "/api/v1/workouts" });
    expect(unauth.statusCode).toBe(401);

    const forbidden = await app.inject({
      method: "GET",
      url: "/api/v1/workouts",
      headers: { Authorization: `Bearer ${nutReadKey}` },
    });
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.json().error).toBe("insufficient_scope");

    const allowed = await app.inject({
      method: "GET",
      url: `/api/v1/nutrition/logs?from=${todayIsoDate()}&to=${todayIsoDate()}`,
      headers: { Authorization: `Bearer ${nutReadKey}` },
    });
    expect(allowed.statusCode).toBe(200);
  });

  it("supports nutrition logs, custom recipes, water, and AI meal parsing", async () => {
    const today = todayIsoDate();

    // Local food search
    const foodsRes = await app.inject({
      method: "GET",
      url: "/api/v1/foods/search?q=chicken&remote=false",
      headers: { Authorization: `Bearer ${fullKey}` },
    });
    expect(foodsRes.statusCode).toBe(200);
    const chicken = foodsRes.json().foods[0];
    expect(chicken).toBeDefined();

    const riceRes = await app.inject({
      method: "GET",
      url: "/api/v1/foods/search?q=jasmine&remote=false",
      headers: { Authorization: `Bearer ${fullKey}` },
    });
    const rice = riceRes.json().foods[0];

    // Create custom recipe
    const recRes = await app.inject({
      method: "POST",
      url: "/api/v1/recipes",
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: {
        name: "Chicken & Rice Bowl",
        servings: 2,
        ingredients: [
          { food_id: chicken.id, servings_count: 4 },
          { food_id: rice.id, servings_count: 3 },
        ],
      },
    });
    expect(recRes.statusCode).toBe(201);
    expect(recRes.json().recipe.calories_per_serving).toBeGreaterThan(400);

    // Log a meal
    const logRes = await app.inject({
      method: "POST",
      url: "/api/v1/nutrition/logs",
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: {
        logged_date: today,
        meal_slot: "lunch",
        entry_type: "food",
        food_id: chicken.id,
        name: chicken.name,
        quantity: 2,
        serving_size: 100,
        serving_unit: "g",
        calories_kcal: 330,
        protein_g: 62,
        carbs_g: 0,
        fat_g: 7.2,
      },
    });
    expect(logRes.statusCode).toBe(201);

    // Log water
    const waterRes = await app.inject({
      method: "POST",
      url: "/api/v1/nutrition/water",
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: { logged_date: today, amount_ml: 500 },
    });
    expect(waterRes.statusCode).toBe(201);

    // Configure AI provider with dummy key and mock transport
    const setAi = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/ai",
      headers: { Authorization: `Bearer ${jwtToken}` },
      payload: {
        provider: "openai_compatible",
        base_url: "https://api.openai.com/v1",
        model: "gpt-mock",
        api_key: "sk-test-secret-1234",
      },
    });
    expect(setAi.statusCode).toBe(200);
    expect(setAi.json().has_api_key).toBe(true);
    expect(setAi.json().api_key_preview).not.toContain("secret-1234");

    setAiTransportForTests(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                items: [
                  {
                    name: "Olive oil",
                    quantity: 1,
                    serving_size: 14,
                    serving_unit: "g",
                    calories_kcal: 119,
                    protein_g: 0,
                    carbs_g: 0,
                    fat_g: 13.5,
                    fiber_g: 0,
                    sugar_g: 0,
                    sodium_mg: 0,
                    confidence: 0.95,
                  },
                ],
              }),
            },
          },
        ],
      }),
      text: async () => "",
    }));

    const aiRes = await app.inject({
      method: "POST",
      url: "/api/v1/nutrition/ai-parse",
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: {
        text: "1 tbsp of olive oil",
        meal_slot: "lunch",
        logged_date: today,
        auto_log: true,
      },
    });
    expect(aiRes.statusCode).toBe(200);
    expect(aiRes.json().items).toHaveLength(1);
    expect(aiRes.json().auto_logged).toBe(true);
    expect(aiRes.json().saved_entries).toHaveLength(1);

    // Several photos at once, as JSON and as a form; more than six are refused
    const photo = { base64: "AAAA", mime_type: "image/jpeg" };
    const parse = (count: number) =>
      app.inject({
        method: "POST",
        url: "/api/v1/nutrition/ai-parse",
        headers: { Authorization: `Bearer ${fullKey}` },
        payload: { images: Array(count).fill(photo) },
      });
    expect((await parse(3)).statusCode).toBe(200);
    expect((await parse(7)).statusCode).toBe(400);
    const file = '--x\r\nContent-Disposition: form-data; name="image"; filename="a.jpg"\r\nContent-Type: image/jpeg\r\n\r\nabc\r\n';
    const form = (count: number) =>
      app.inject({
        method: "POST",
        url: "/api/v1/nutrition/ai-parse",
        headers: { Authorization: `Bearer ${fullKey}`, "content-type": "multipart/form-data; boundary=x" },
        payload: `${file.repeat(count)}--x--\r\n`,
      });
    expect((await form(6)).statusCode).toBe(200);
    expect((await form(7)).statusCode).toBe(413);

    // Summary check
    const sumRes = await app.inject({
      method: "GET",
      url: "/api/v1/nutrition/summary?days=30",
      headers: { Authorization: `Bearer ${nutReadKey}` },
    });
    expect(sumRes.statusCode).toBe(200);
    expect(sumRes.json().averages.calories_kcal).toBeCloseTo(449, 0);
    expect(sumRes.json().averages.water_ml).toBe(500);
  });

  it("allows an external AI coach API key to build and update a multi-exercise routine with supersets", async () => {
    const exRes = await app.inject({
      method: "GET",
      url: "/api/v1/exercises",
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(exRes.statusCode).toBe(200);
    const list = exRes.json().exercises as Array<{ id: string; slug: string }>;
    expect(list.length).toBeGreaterThanOrEqual(100);
    benchId = list.find((e) => e.slug === "barbell-bench-press")!.id;
    rowId = list.find((e) => e.slug === "barbell-bent-over-row")!.id;
    pushupId = list.find((e) => e.slug === "push-up")!.id;

    // Single payload routine create using folder_name & exercise_slug + supersets
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/routines",
      headers: { Authorization: `Bearer ${coachKey}` },
      payload: {
        name: "Upper Power A",
        folder_name: "PPL Split",
        notes: "AI-programmed upper strength session",
        exercises: [
          {
            exercise_slug: "barbell-bench-press",
            rest_seconds: 150,
            superset_id: 0,
            sets: [
              { set_type: "warmup", target_weight_kg: 60, target_reps: 8 },
              { set_type: "normal", target_weight_kg: 100, target_reps: 5, target_rpe: 8 },
              { set_type: "normal", target_weight_kg: 100, target_reps: 5, target_rpe: 8.5 },
            ],
          },
          {
            exercise_slug: "barbell-bent-over-row",
            rest_seconds: 120,
            superset_id: 0,
            sets: [
              { set_type: "normal", target_weight_kg: 80, target_reps: 8, target_rpe: 8 },
              { set_type: "normal", target_weight_kg: 80, target_reps: 8, target_rpe: 8.5 },
            ],
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().routine;
    createdRoutineId = created.id;
    expect(created.folder_id).toBeTruthy();
    expect(created.exercises).toHaveLength(2);
    expect(created.exercises[0].superset_id).toBe(0);
    expect(created.exercises[1].superset_id).toBe(0);
    expect(created.exercises[0].sets).toHaveLength(3);

    // Update routine via PUT
    const updRes = await app.inject({
      method: "PUT",
      url: `/api/v1/routines/${createdRoutineId}`,
      headers: { Authorization: `Bearer ${coachKey}` },
      payload: {
        name: "Upper Power A v2",
        exercises: [
          {
            exercise_id: benchId,
            rest_seconds: 180,
            superset_id: 0,
            sets: [
              { set_type: "normal", target_weight_kg: 100, target_reps: 5, target_rpe: 8 },
            ],
          },
          {
            exercise_id: rowId,
            rest_seconds: 120,
            superset_id: 0,
            sets: [
              { set_type: "normal", target_weight_kg: 80, target_reps: 8, target_rpe: 8 },
            ],
          },
          {
            exercise_id: pushupId,
            rest_seconds: 60,
            sets: [{ set_type: "failure", target_reps: 20 }],
          },
        ],
      },
    });
    expect(updRes.statusCode).toBe(200);
    expect(updRes.json().routine.name).toBe("Upper Power A v2");
    expect(updRes.json().routine.exercises).toHaveLength(3);
  });

  it("handles active workouts, ghost values, PR detection, routine diff sync, history & analytics", async () => {
    // 1. Start active workout from routine
    const start1 = await app.inject({
      method: "POST",
      url: "/api/v1/workouts/active",
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: { routine_id: createdRoutineId },
    });
    expect(start1.statusCode).toBe(201);
    const activeId = start1.json().workout.id;

    // 2. Finish with heavier weight to trigger PRs and routine diff
    const fin1 = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/active/${activeId}/finish`,
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: {
        duration_seconds: 2700,
        update_routine: true,
        exercises: [
          {
            exercise_id: benchId,
            rest_seconds: 180,
            superset_id: 0,
            sets: [
              { set_type: "normal", weight_kg: 105, reps: 5, rpe: 8.5, is_completed: true },
              { set_type: "normal", weight_kg: 105, reps: 5, rpe: 9, is_completed: true },
            ],
          },
          {
            exercise_id: rowId,
            rest_seconds: 120,
            superset_id: 0,
            sets: [{ set_type: "normal", weight_kg: 82.5, reps: 8, rpe: 8, is_completed: true }],
          },
          {
            exercise_id: pushupId,
            rest_seconds: 60,
            sets: [{ set_type: "failure", reps: 22, is_completed: true }],
          },
        ],
      },
    });
    expect(fin1.statusCode).toBe(200);
    const finBody = fin1.json();
    expect(finBody.routine_diff_detected).toBe(true);
    expect(finBody.routine_updated).toBe(true);
    expect(finBody.new_prs.length).toBeGreaterThanOrEqual(4);

    // 2b. Verify 1-click conversion from workout to routine
    const toRoutine = await app.inject({
      method: "POST",
      url: `/api/v1/workouts/${activeId}/to-routine`,
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: { name: "Saved From History" },
    });
    expect(toRoutine.statusCode).toBe(201);
    expect(toRoutine.json().routine.name).toBe("Saved From History");
    expect(toRoutine.json().routine.exercises[0].superset_id).toBe(0);

    // 3. Verify routine was synced to 105kg bench
    const routCheck = await app.inject({
      method: "GET",
      url: `/api/v1/routines/${createdRoutineId}`,
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(routCheck.json().routine.exercises[0].sets[0].target_weight_kg).toBe(105);

    // 4. Verify ghost previous sets endpoint
    const prevSets = await app.inject({
      method: "GET",
      url: `/api/v1/exercises/${benchId}/previous-sets`,
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(prevSets.statusCode).toBe(200);
    expect(prevSets.json().sets[0].weight_kg).toBe(105);

    // 5. Log body metric
    const metricRes = await app.inject({
      method: "POST",
      url: "/api/v1/metrics/body",
      headers: { Authorization: `Bearer ${fullKey}` },
      payload: {
        recorded_date: todayIsoDate(),
        weight_kg: 82.4,
        body_fat_pct: 14.5,
        waist_cm: 83,
      },
    });
    expect(metricRes.statusCode).toBe(201);

    // 6. Exercise history + workout analytics summary + unified analytics
    const histRes = await app.inject({
      method: "GET",
      url: `/api/v1/exercises/${benchId}/history`,
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(histRes.statusCode).toBe(200);
    expect(histRes.json().sessions).toHaveLength(1);
    expect(histRes.json().progression[0].epley_1rm_kg).toBeCloseTo(122.5, 1);

    const analyticsRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts/analytics/summary?days=30",
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(analyticsRes.statusCode).toBe(200);
    expect(analyticsRes.json().total_workouts).toBe(1);
    expect(analyticsRes.json().current_streak_days).toBeGreaterThanOrEqual(1);

    const muscleDaysRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts/analytics/muscle-days?days=7",
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(muscleDaysRes.statusCode).toBe(200);
    const muscleDays = muscleDaysRes.json().days as Array<{ date: string; muscles: Record<string, number> }>;
    expect(muscleDays).toHaveLength(7);
    expect(muscleDays.some((d) => Object.keys(d.muscles).length > 0)).toBe(true);

    expect(muscleDaysRes.json().entries).toBeUndefined();
    const detailsRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts/analytics/muscle-days?days=7&details=1",
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    const details = detailsRes.json() as {
      entries: Array<{ exercise_id: string; sets: number; volume_kg: number; records: number }>;
      exercises: Record<string, { name: string; primary: string }>;
    };
    const bench = details.entries.find((e) => e.exercise_id === benchId)!;
    expect(details.exercises[benchId].primary).toBe("chest");
    expect(bench.sets).toBeGreaterThan(0);
    expect(bench.volume_kg).toBeGreaterThan(0);
    expect(bench.records).toBeGreaterThan(0);

    // "All" in Analytics asks for the whole history, which can be years
    const allTimeRes = await app.inject({
      method: "GET",
      url: "/api/v1/workouts/analytics/muscle-days?days=1800",
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(allTimeRes.statusCode).toBe(200);
    expect(allTimeRes.json().days).toHaveLength(1800);

    const unifiedRes = await app.inject({
      method: "GET",
      url: `/api/v1/analytics/unified?days=30&exercise_id=${benchId}`,
      headers: { Authorization: `Bearer ${coachKey}` },
    });
    expect(unifiedRes.statusCode).toBe(200);
    expect(unifiedRes.json().timeline).toHaveLength(30);
  });
});
