import { describe, expect, it } from "vitest";
import { searchVariants } from "../services/food-providers.js";
import { GENERIC_FOODS } from "../db/foods-generic.js";

describe("generic foods + search variants", () => {
  it("ships a large bilingual generic list with sane numbers", () => {
    expect(GENERIC_FOODS.length).toBeGreaterThan(300);
    expect(new Set(GENERIC_FOODS.map((f) => f.externalId)).size).toBe(GENERIC_FOODS.length);
    const egg = GENERIC_FOODS.find((f) => f.name.includes("Hühnerei, Vollei"));
    expect(egg).toBeTruthy();
    expect(egg!.servingSize).toBe(53);
    for (const f of GENERIC_FOODS) {
      expect(f.caloriesKcal).toBeGreaterThanOrEqual(0);
      // Atwater sanity: macros explain roughly the calories (alcohol/rounding tolerance)
      const est = f.proteinG * 4 + (f.carbsG - f.fiberG) * 4 + f.fiberG * 2 + f.fatG * 9;
      if (f.caloriesKcal > 40 && !/Wein|Bier|Wodka|wine|beer|Vodka/i.test(f.name)) {
        expect(Math.abs(est - f.caloriesKcal) / f.caloriesKcal, f.name).toBeLessThan(0.5);
      }
    }
  });
  it("matches umlaut spellings and synonyms", () => {
    expect(searchVariants("Huhnerei")).toContain("hühnerei");
    expect(searchVariants("Huehnerei")).toContain("hühnerei");
    expect(searchVariants("Eier")).toContain("egg");
    expect(searchVariants("Käse")).toContain("kase");
  });
});

import { afterAll, beforeAll } from "vitest";
import { getDb, closeDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { searchLocalFoods } from "../services/food-providers.js";
import { users } from "../db/schema.js";

describe("local search against seeded DB", () => {
  let uid = "";
  beforeAll(async () => {
    await runMigrations();
    await seedDatabase();
    const [u] = await getDb().insert(users).values({ email: `fs-${Date.now()}@x.io`, passwordHash: "x", displayName: "fs" } as never).returning({ id: users.id });
    uid = u.id;
  });
  afterAll(async () => {
    const { eq } = await import("drizzle-orm");
    await getDb().delete(users).where(eq(users.id, uid));
    await closeDb();
  });
  it("finds Hühnerei however it is typed", async () => {
    for (const q of ["Hühnerei", "huhnerei", "Huehnerei", "Eier", "egg"]) {
      const r = await searchLocalFoods(getDb(), uid, q);
      expect(r.some((f) => /Hühnerei/.test(f.name)), q).toBe(true);
    }
    const multi = await searchLocalFoods(getDb(), uid, "hähnchenbrust roh");
    expect(multi[0].name).toMatch(/Chicken breast, raw/);
  });
});

import { parseFatSecretDescription } from "../services/food-providers.js";
describe("FatSecret description parser", () => {
  it("parses per-100g and per-serving descriptions", () => {
    const a = parseFatSecretDescription("Per 100g - Calories: 52kcal | Fat: 0.17g | Carbs: 13.81g | Protein: 0.26g");
    expect(a).toMatchObject({ servingSize: 100, servingUnit: "g", kcal: 52, fat: 0.17, carbs: 13.81, protein: 0.26 });
    const b = parseFatSecretDescription("Per 1 medium - Calories: 95kcal | Fat: 0.31g | Carbs: 25.13g | Protein: 0.47g");
    expect(b).toMatchObject({ servingSize: 1, servingUnit: "serving", kcal: 95, servingLabel: "1 medium" });
    expect(parseFatSecretDescription("garbage")).toBeNull();
  });
});
