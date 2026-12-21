import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, inArray } from "drizzle-orm";
import { calculateNutritionTargets, todayIsoDate } from "@anvil/shared";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { foods, routines, users } from "../db/schema.js";
import { setHevyFetchForTests } from "../services/hevy-routines.js";

let app: FastifyInstance;
let userToken = "";
let userId = "";
let createdFoodId = "";

const stamp = Date.now();
const userEmail = `v030-user-${stamp}@anvil.local`;

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();

  const reg = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: {
      email: userEmail,
      password: "StrongPassword123!",
      display_name: "Anvil v0.3.0 Tester",
    },
  });
  expect(reg.statusCode).toBe(201);
  userToken = reg.json().token;
  userId = reg.json().user.id;
});

afterAll(async () => {
  setHevyFetchForTests(null);
  const db = getDb();
  if (createdFoodId) {
    await db.delete(foods).where(inArray(foods.id, [createdFoodId]));
  }
  if (userId) {
    await db.delete(routines).where(eq(routines.userId, userId));
    await db.delete(users).where(inArray(users.id, [userId]));
  }
  await app.close();
  await closeDb();
});

describe("Anvil v0.3.0 Features", () => {
  it("reports a valid semver version on /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("allows PUT, PATCH, and DELETE CORS preflight requests from Capacitor Android origin", async () => {
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      const preflight = await app.inject({
        method: "OPTIONS",
        url: "/api/v1/nutrition/day-type",
        headers: {
          origin: "https://localhost",
          "access-control-request-method": method,
          "access-control-request-headers": "authorization,content-type",
        },
      });
      expect(preflight.statusCode).toBe(204);
      const allowMethods = String(preflight.headers["access-control-allow-methods"] ?? "");
      expect(allowMethods).toContain(method);
      expect(preflight.headers["access-control-allow-origin"]).toBe("https://localhost");
    }
  });

  it("calculates Mifflin-St Jeor nutrition targets accurately with floors and macro alignment", () => {
    const cut = calculateNutritionTargets({
      sex: "male",
      age: 28,
      height_cm: 180,
      weight_kg: 80,
      activity_level: "moderate",
      goal: "fat_loss",
      rate: "moderate",
      protein_g_per_kg: 2.0,
      fat_pct: 25,
    });
    const maintain = calculateNutritionTargets({
      sex: "male",
      age: 28,
      height_cm: 180,
      weight_kg: 80,
      activity_level: "moderate",
      goal: "maintenance",
      protein_g_per_kg: 2.0,
      fat_pct: 25,
    });
    const bulk = calculateNutritionTargets({
      sex: "male",
      age: 28,
      height_cm: 180,
      weight_kg: 80,
      activity_level: "moderate",
      goal: "muscle_gain",
      rate: "moderate",
      protein_g_per_kg: 2.0,
      fat_pct: 25,
    });

    // BMR = 10*80 + 6.25*180 - 5*28 + 5 = 800 + 1125 - 140 + 5 = 1790
    expect(maintain.bmr).toBe(1790);
    expect(maintain.tdee).toBe(Math.round(1790 * 1.55));
    expect(cut.target_kcal).toBeLessThan(maintain.target_kcal);
    expect(maintain.target_kcal).toBeLessThan(bulk.target_kcal);
    expect(maintain.training_goal.calories_kcal).toBeGreaterThan(maintain.rest_goal.calories_kcal);

    // Macro calorie alignment
    const g = maintain.default_goal;
    expect(g.calories_kcal).toBe(Math.round(g.protein_g * 4 + g.carbs_g * 4 + g.fat_g * 9));
    expect(g.protein_g).toBe(160);

    // Female floor (1200 kcal minimum)
    const femaleFloor = calculateNutritionTargets({
      sex: "female",
      age: 45,
      height_cm: 155,
      weight_kg: 50,
      activity_level: "sedentary",
      goal: "fat_loss",
      rate: "aggressive",
      protein_g_per_kg: 1.6,
      fat_pct: 25,
    });
    expect(femaleFloor.target_kcal).toBeGreaterThanOrEqual(1200);

    // Male floor (1500 kcal minimum)
    const maleFloor = calculateNutritionTargets({
      sex: "male",
      age: 55,
      height_cm: 165,
      weight_kg: 55,
      activity_level: "sedentary",
      goal: "fat_loss",
      rate: "aggressive",
      protein_g_per_kg: 1.6,
      fat_pct: 25,
    });
    expect(maleFloor.target_kcal).toBeGreaterThanOrEqual(1500);
  });

  it("persists nutrition_target_mode and nutrition_profile, applying same vs split targets", async () => {
    const profile = {
      sex: "male" as const,
      age: 27,
      height_cm: 182,
      weight_kg: 82,
      activity_level: "moderate" as const,
      goal: "muscle_gain" as const,
      rate: "mild" as const,
      protein_g_per_kg: 2.0,
      fat_pct: 25,
      training_day_kcal_delta: 200,
    };

    const patchRes = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: {
        nutrition_target_mode: "same",
        nutrition_profile: profile,
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().user.nutrition_target_mode).toBe("same");
    expect(patchRes.json().user.nutrition_profile.height_cm).toBe(182);

    const meRes = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.nutrition_target_mode).toBe("same");
    expect(meRes.json().user.nutrition_profile.goal).toBe("muscle_gain");

    const goalsRes = await app.inject({
      method: "PUT",
      url: "/api/v1/nutrition/goals",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: {
        goals: [
          {
            day_type: "default",
            calories_kcal: 2400,
            protein_g: 170,
            carbs_g: 260,
            fat_g: 75,
            fiber_g: 34,
            sugar_g: 50,
            sodium_mg: 2300,
            water_ml: 3000,
          },
          {
            day_type: "training",
            calories_kcal: 2750,
            protein_g: 175,
            carbs_g: 340,
            fat_g: 76,
            fiber_g: 38,
            sugar_g: 60,
            sodium_mg: 2300,
            water_ml: 3500,
          },
          {
            day_type: "rest",
            calories_kcal: 2150,
            protein_g: 170,
            carbs_g: 205,
            fat_g: 72,
            fiber_g: 30,
            sugar_g: 45,
            sodium_mg: 2300,
            water_ml: 2800,
          },
        ],
      },
    });
    expect(goalsRes.statusCode).toBe(200);

    const today = todayIsoDate();
    // Explicitly mark today as training day
    const dayTypeRes = await app.inject({
      method: "PUT",
      url: "/api/v1/nutrition/day-type",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: { date: today, day_type: "training" },
    });
    expect(dayTypeRes.statusCode).toBe(200);

    // When mode is "same", unified default target (2400) must apply even on training day
    const sameLogs = await app.inject({
      method: "GET",
      url: `/api/v1/nutrition/logs?from=${today}&to=${today}`,
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(sameLogs.statusCode).toBe(200);
    expect(sameLogs.json().days[0].target_mode).toBe("same");
    expect(Number(sameLogs.json().days[0].target.calories_kcal)).toBe(2400);

    // Switch to "split", training target (2750) should apply
    const splitPatch = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: { nutrition_target_mode: "split" },
    });
    expect(splitPatch.statusCode).toBe(200);

    const splitLogs = await app.inject({
      method: "GET",
      url: `/api/v1/nutrition/logs?from=${today}&to=${today}`,
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(splitLogs.statusCode).toBe(200);
    expect(splitLogs.json().days[0].target_mode).toBe("split");
    expect(Number(splitLogs.json().days[0].target.calories_kcal)).toBe(2750);
  });

  it("stores food image/metadata, returns usage_count on GET /foods/:id, and toggles favorites", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/foods",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: {
        name: "High Protein Skyr",
        brand: "Anvil Dairy",
        serving_size: 150,
        serving_unit: "g",
        calories_kcal: 95,
        protein_g: 16.5,
        carbs_g: 6,
        fat_g: 0.3,
        fiber_g: 0,
        sugar_g: 6,
        sodium_mg: 55,
        image_url: "https://images.example.com/skyr.jpg",
        nutriscore_grade: "a",
        ingredients_text: "Pasteurized skim milk, live cultures",
        serving_label: "1 cup (150g)",
        category: "Yogurt",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const food = createRes.json().food;
    createdFoodId = food.id;
    expect(food.image_url).toBe("https://images.example.com/skyr.jpg");
    expect(food.nutriscore_grade).toBe("a");
    expect(food.serving_label).toBe("1 cup (150g)");
    expect(food.category).toBe("Yogurt");

    // Log once
    const logRes = await app.inject({
      method: "POST",
      url: "/api/v1/nutrition/logs",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: {
        logged_date: todayIsoDate(),
        meal_slot: "breakfast",
        entry_type: "food",
        food_id: createdFoodId,
        name: food.name,
        quantity: 1,
        serving_size: 150,
        serving_unit: "g",
        calories_kcal: 95,
        protein_g: 16.5,
        carbs_g: 6,
        fat_g: 0.3,
      },
    });
    expect(logRes.statusCode).toBe(201);

    const detailRes = await app.inject({
      method: "GET",
      url: `/api/v1/foods/${createdFoodId}`,
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json();
    expect(detail.food.image_url).toBe("https://images.example.com/skyr.jpg");
    expect(detail.food.ingredients_text).toContain("skim milk");
    expect(detail.usage_count).toBeGreaterThanOrEqual(1);
    expect(detail.last_logged_at).toBeTruthy();

    // Toggle favorite
    const favRes = await app.inject({
      method: "PUT",
      url: `/api/v1/foods/${createdFoodId}`,
      headers: { Authorization: `Bearer ${userToken}` },
      payload: { is_favorite: true },
    });
    expect(favRes.statusCode).toBe(200);
    expect(favRes.json().food.is_favorite).toBe(true);
  });

  it("imports routines from Hevy API with mocked fetch and skips duplicates on re-import", async () => {
    setHevyFetchForTests(async (url) => {
      if (url.includes("/routine_folders")) {
        return {
          ok: true,
          status: 200,
          text: async () => "",
          json: async () => ({
            page_count: 1,
            routine_folders: [{ id: 42, title: "Hevy PPL" }],
          }),
        };
      }
      if (url.includes("/routines")) {
        return {
          ok: true,
          status: 200,
          text: async () => "",
          json: async () => ({
            page_count: 1,
            routines: [
              {
                id: "r-1",
                title: "API Push Day",
                notes: "Imported from mocked API",
                folder_id: 42,
                exercises: [
                  {
                    index: 0,
                    title: "Bench Press (Barbell)",
                    superset_id: 0,
                    rest_seconds: 120,
                    sets: [
                      { index: 0, type: "warmup", weight_kg: 60, reps: 10 },
                      { index: 1, type: "normal", weight_kg: 90, reps: 8, rpe: 8.5 },
                    ],
                  },
                  {
                    index: 1,
                    title: "Lateral Raise (Dumbbell)",
                    superset_id: 0,
                    rest_seconds: 60,
                    sets: [{ index: 0, type: "normal", weight_kg: 12, reps: 15 }],
                  },
                ],
              },
            ],
          }),
        };
      }
      return {
        ok: false,
        status: 404,
        text: async () => "Not found",
        json: async () => ({}),
      };
    });

    const first = await app.inject({
      method: "POST",
      url: "/api/v1/routines/import/hevy-api",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: { api_key: "mock-hevy-api-key-123" },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().source).toBe("hevy_api");
    expect(first.json().routines_imported).toBe(1);
    expect(first.json().folders_created).toBe(1);

    // Re-import skips duplicate
    const second = await app.inject({
      method: "POST",
      url: "/api/v1/routines/import/hevy-api",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: { api_key: "mock-hevy-api-key-123" },
    });
    expect(second.statusCode).toBe(200);
    expect(second.json().routines_imported).toBe(0);
    expect(second.json().routines_skipped_duplicate).toBe(1);
    setHevyFetchForTests(null);
  });

  it("imports routines from pasted Hevy share text with lb-to-kg conversion and shorthand sets", async () => {
    const pasted = [
      "Text Upper Body",
      "Incline Bench Press (Barbell)",
      "Set 1: 135 lb x 10",
      "Set 2: 145 lb x 8",
      "",
      "Cable Fly (Cable)",
      "3 x 12",
    ].join("\n");

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/routines/import/hevy-text",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: { text: pasted, folder_name: "Pasted Folder" },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.source).toBe("hevy_text");
    expect(body.routines_imported).toBe(1);
    const routineId = body.imported_routines[0].id;

    const getRes = await app.inject({
      method: "GET",
      url: `/api/v1/routines/${routineId}`,
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    const routine = getRes.json().routine;
    expect(routine.exercises).toHaveLength(2);
    // 135 lb ≈ 61.2 kg
    expect(routine.exercises[0].sets[0].target_weight_kg).toBeCloseTo(61.2, 0);
    expect(routine.exercises[0].sets[0].target_reps).toBe(10);
    // 3 x 12 shorthand creates 3 sets of 12 reps
    expect(routine.exercises[1].sets).toHaveLength(3);
    expect(routine.exercises[1].sets[0].target_reps).toBe(12);
  });

  it("extracts routine templates from Hevy 14-column CSV with dry-run preview and selective import", async () => {
    const csv = [
      `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"`,
      `"Leg Day CSV","10 Dec 2026, 10:00","10 Dec 2026, 11:00","Older leg day","Squat (Barbell)",,,"0","normal","100","8",,,"8"`,
      `"Leg Day CSV","18 Dec 2026, 10:00","18 Dec 2026, 11:00","Latest leg day","Squat (Barbell)",,,"0","normal","110","6",,,"9"`,
      `"Arm Day CSV","15 Dec 2026, 18:00","15 Dec 2026, 18:45","","Bicep Curl (Dumbbell)","0","","0","normal","14","12",,,"8"`,
      `"Arm Day CSV","15 Dec 2026, 18:00","15 Dec 2026, 18:45","","Triceps Rope Pushdown","0","","0","normal","25","12",,,"8.5"`,
    ].join("\n");

    // Dry run returns 2 unique templates, keeping latest session (18 Dec for Leg Day CSV)
    const dryRes = await app.inject({
      method: "POST",
      url: "/api/v1/routines/import/hevy-csv?dry_run=true",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: { csv },
    });
    expect(dryRes.statusCode).toBe(200);
    const dry = dryRes.json();
    expect(dry.dry_run).toBe(true);
    expect(dry.templates).toHaveLength(2);
    expect(dry.routines_imported).toBe(0);
    const legTpl = dry.templates.find((t: { title: string }) => t.title === "Leg Day CSV");
    expect(legTpl.last_performed.slice(0, 10)).toBe("2026-12-18");

    // Selective import only imports "Leg Day CSV"
    const importRes = await app.inject({
      method: "POST",
      url: "/api/v1/routines/import/hevy-csv",
      headers: { Authorization: `Bearer ${userToken}` },
      payload: {
        csv,
        folder_name: "CSV Templates",
        titles: ["Leg Day CSV"],
      },
    });
    expect(importRes.statusCode).toBe(200);
    const imported = importRes.json();
    expect(imported.routines_imported).toBe(1);
    expect(imported.imported_routines[0].name).toBe("Leg Day CSV");

    const rRes = await app.inject({
      method: "GET",
      url: `/api/v1/routines/${imported.imported_routines[0].id}`,
      headers: { Authorization: `Bearer ${userToken}` },
    });
    expect(rRes.statusCode).toBe(200);
    // Latest session weight (110 kg, NOT 100 kg)
    expect(rRes.json().routine.exercises[0].sets[0].target_weight_kg).toBe(110);
    expect(rRes.json().routine.exercises[0].sets[0].target_reps).toBe(6);
  });
});
