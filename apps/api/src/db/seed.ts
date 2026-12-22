import path from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { getDb, closeDb } from "./client.js";
import { exercises, foods } from "./schema.js";
import { SEED_EXERCISES } from "./exercises-data.js";
import { SEED_FOODS } from "./foods-data.js";
import { GENERIC_FOODS } from "./foods-generic.js";

export async function seedDatabase(): Promise<{ exercisesSeeded: number; foodsSeeded: number }> {
  const db = getDb();

  let exercisesSeeded = 0;
  for (const ex of SEED_EXERCISES) {
    const imgs = ex.imageUrls ?? [];
    const result = await db
      .insert(exercises)
      .values({
        userId: null,
        slug: ex.slug,
        name: ex.name,
        primaryMuscle: ex.primaryMuscle,
        secondaryMuscles: ex.secondaryMuscles,
        equipment: ex.equipment,
        trackingType: ex.trackingType,
        instructions: ex.instructions,
        imageUrls: imgs,
        isCustom: false,
      })
      .onConflictDoNothing({
        target: [exercises.slug],
        where: sql`${exercises.userId} IS NULL`,
      })
      .returning({ id: exercises.id });
    if (result.length > 0) {
      exercisesSeeded++;
    } else if (imgs.length > 0) {
      await db
        .update(exercises)
        .set({ imageUrls: imgs })
        .where(
          sql`${exercises.userId} IS NULL AND ${exercises.slug} = ${ex.slug} AND ${exercises.imageUrls} IS DISTINCT FROM ARRAY[${sql.join(imgs.map((u) => sql`${u}`), sql`, `)}]::text[]`
        );
    }
  }

  let foodsSeeded = 0;
  for (const f of [...SEED_FOODS, ...GENERIC_FOODS]) {
    const result = await db
      .insert(foods)
      .values({
        userId: null,
        source: "custom",
        externalId: f.externalId,
        name: f.name,
        brand: f.brand,
        servingSize: f.servingSize,
        servingUnit: f.servingUnit,
        caloriesKcal: f.caloriesKcal,
        proteinG: f.proteinG,
        carbsG: f.carbsG,
        fatG: f.fatG,
        fiberG: f.fiberG,
        sugarG: f.sugarG,
        sodiumMg: f.sodiumMg,
        servingLabel: (f as { servingLabel?: string | null }).servingLabel ?? null,
        category: "Generic",
        isFavorite: false,
        cachedAt: new Date(),
      })
      .onConflictDoNothing({
        target: [foods.source, foods.externalId],
        where: sql`${foods.externalId} IS NOT NULL`,
      })
      .returning({ id: foods.id });
    if (result.length > 0) foodsSeeded++;
  }

  return { exercisesSeeded, foodsSeeded };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seedDatabase()
    .then(async (counts) => {
      console.log(`Seed complete: +${counts.exercisesSeeded} exercises, +${counts.foodsSeeded} foods.`);
      await closeDb();
    })
    .catch(async (err) => {
      console.error("Seed failed:", err);
      await closeDb();
      process.exit(1);
    });
}
