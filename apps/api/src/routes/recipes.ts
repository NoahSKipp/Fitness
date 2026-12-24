import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { CreateRecipeSchema, UpdateRecipeSchema, round2 } from "@anvil/shared";
import { getDb, type Database } from "../db/client.js";
import { foods, recipeIngredients, recipes } from "../db/schema.js";

async function hydrateRecipes(db: Database, rows: (typeof recipes.$inferSelect)[]) {
  if (rows.length === 0) return [];
  const recipeIds = rows.map((r) => r.id);
  const ingRows = await db
    .select({ ing: recipeIngredients, food: foods })
    .from(recipeIngredients)
    .innerJoin(foods, eq(recipeIngredients.foodId, foods.id))
    .where(inArray(recipeIngredients.recipeId, recipeIds))
    .orderBy(asc(recipeIngredients.sortOrder));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    servings: r.servings,
    calories_per_serving: r.caloriesPerServing,
    protein_per_serving: r.proteinPerServing,
    carbs_per_serving: r.carbsPerServing,
    fat_per_serving: r.fatPerServing,
    fiber_per_serving: r.fiberPerServing,
    sugar_per_serving: r.sugarPerServing,
    sodium_per_serving: r.sodiumPerServing,
    created_at: r.createdAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
    ingredients: ingRows
      .filter((x) => x.ing.recipeId === r.id)
      .map((x) => ({
        id: x.ing.id,
        food_id: x.ing.foodId,
        food_name: x.food.name,
        brand: x.food.brand,
        serving_size: x.food.servingSize,
        serving_unit: x.food.servingUnit,
        servings_count: x.ing.servingsCount,
        amount: x.ing.amount,
        unit: x.ing.unit,
        sort_order: x.ing.sortOrder,
        calories_kcal: round2(x.food.caloriesKcal * x.ing.servingsCount),
        protein_g: round2(x.food.proteinG * x.ing.servingsCount),
        carbs_g: round2(x.food.carbsG * x.ing.servingsCount),
        fat_g: round2(x.food.fatG * x.ing.servingsCount),
      })),
  }));
}

async function computeMacrosForIngredients(
  db: Database,
  userId: string,
  servings: number,
  ingredients: Array<{ food_id: string; servings_count: number }>
) {
  const foodIds = Array.from(new Set(ingredients.map((i) => i.food_id)));
  const foodRows = await db.select().from(foods).where(and(inArray(foods.id, foodIds), or(isNull(foods.userId), eq(foods.userId, userId))));
  const map = new Map(foodRows.map((f) => [f.id, f]));

  let cal = 0, pro = 0, carb = 0, fat = 0, fiber = 0, sugar = 0, sodium = 0;
  for (const item of ingredients) {
    const f = map.get(item.food_id);
    if (!f) {
      const err = new Error(`Food ${item.food_id} not found.`) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    const mult = item.servings_count;
    cal += f.caloriesKcal * mult;
    pro += f.proteinG * mult;
    carb += f.carbsG * mult;
    fat += f.fatG * mult;
    fiber += f.fiberG * mult;
    sugar += f.sugarG * mult;
    sodium += f.sodiumMg * mult;
  }

  const div = servings > 0 ? servings : 1;
  return {
    caloriesPerServing: round2(cal / div),
    proteinPerServing: round2(pro / div),
    carbsPerServing: round2(carb / div),
    fatPerServing: round2(fat / div),
    fiberPerServing: round2(fiber / div),
    sugarPerServing: round2(sugar / div),
    sodiumPerServing: round2(sodium / div),
  };
}

export const recipesRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    {
      preHandler: [app.authenticate(["nutrition:read"])],
      schema: {
        tags: ["Nutrition", "Recipes"],
        summary: "List custom multi-ingredient recipes with per-serving macros",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const db = getDb();
      const rows = await db
        .select()
        .from(recipes)
        .where(eq(recipes.userId, request.auth.userId))
        .orderBy(desc(recipes.updatedAt));
      return { recipes: await hydrateRecipes(db, rows) };
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition", "Recipes"],
        summary: "Create a custom recipe with automatic per-serving macro calculation",
        security: [{ bearerAuth: [] }],
        body: CreateRecipeSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const macros = await computeMacrosForIngredients(db, request.auth.userId, b.servings, b.ingredients);

      const created = await db.transaction(async (tx) => {
        const [recipe] = await tx
          .insert(recipes)
          .values({
            userId: request.auth.userId,
            name: b.name.trim(),
            description: b.description ?? null,
            servings: b.servings,
            ...macros,
          })
          .returning();

        await tx.insert(recipeIngredients).values(
          b.ingredients.map((ing, i) => ({
            recipeId: recipe.id,
            foodId: ing.food_id,
            servingsCount: ing.servings_count,
            amount: ing.amount ?? null,
            unit: ing.unit ?? null,
            sortOrder: ing.sort_order ?? i,
          }))
        );
        return recipe;
      });

      const [hydrated] = await hydrateRecipes(db, [created]);
      return reply.code(201).send({ recipe: hydrated });
    }
  );

  app.put(
    "/:id",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition", "Recipes"],
        summary: "Update a custom recipe and recompute per-serving macros",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateRecipeSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(recipes)
        .where(and(eq(recipes.id, request.params.id), eq(recipes.userId, request.auth.userId)))
        .limit(1);
      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Recipe not found." });
      }

      const b = request.body;
      const newServings = b.servings ?? existing.servings;
      const currentIngredients = b.ingredients
        ? b.ingredients
        : (
            await db
              .select()
              .from(recipeIngredients)
              .where(eq(recipeIngredients.recipeId, existing.id))
          ).map((r) => ({
            food_id: r.foodId,
            servings_count: r.servingsCount,
            amount: r.amount,
            unit: r.unit,
            sort_order: r.sortOrder,
          }));

      const macros = await computeMacrosForIngredients(db, request.auth.userId, newServings, currentIngredients);

      const updated = await db.transaction(async (tx) => {
        const [rec] = await tx
          .update(recipes)
          .set({
            name: b.name?.trim() ?? existing.name,
            description: b.description !== undefined ? b.description : existing.description,
            servings: newServings,
            ...macros,
            updatedAt: new Date(),
          })
          .where(eq(recipes.id, existing.id))
          .returning();

        if (b.ingredients) {
          await tx.delete(recipeIngredients).where(eq(recipeIngredients.recipeId, existing.id));
          await tx.insert(recipeIngredients).values(
            b.ingredients.map((ing, i) => ({
              recipeId: existing.id,
              foodId: ing.food_id,
              servingsCount: ing.servings_count,
              amount: ing.amount ?? null,
              unit: ing.unit ?? null,
              sortOrder: ing.sort_order ?? i,
            }))
          );
        }
        return rec;
      });

      const [hydrated] = await hydrateRecipes(db, [updated]);
      return reply.send({ recipe: hydrated });
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition", "Recipes"],
        summary: "Delete a custom recipe",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(recipes)
        .where(and(eq(recipes.id, request.params.id), eq(recipes.userId, request.auth.userId)))
        .returning({ id: recipes.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Recipe not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );
};
