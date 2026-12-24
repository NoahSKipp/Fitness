import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { CreateFoodSchema, UpdateFoodSchema } from "@anvil/shared";
import { getDb } from "../db/client.js";
import { foods, nutritionLogs, users } from "../db/schema.js";
import {
  cacheExternalFoods,
  lookupOpenFoodFactsBarcode,
  searchLocalFoods,
  searchFatSecret,
  searchOpenFoodFacts,
  searchSwissFoods,
  searchUsdaFoods,
} from "../services/food-providers.js";
import { setSharedFavorite, withFavorites } from "../services/food-favorites.js";
import { limit } from "../services/rate-limit.js";
import { getFoodProviderConfig } from "../services/food-provider-config.js";

function serializeFood(f: typeof foods.$inferSelect) {
  return {
    id: f.id,
    user_id: f.userId,
    source: f.source,
    created_by: f.createdBy,
    external_id: f.externalId,
    barcode: f.barcode,
    name: f.name,
    brand: f.brand,
    serving_size: f.servingSize,
    serving_unit: f.servingUnit,
    calories_kcal: f.caloriesKcal,
    protein_g: f.proteinG,
    carbs_g: f.carbsG,
    fat_g: f.fatG,
    fiber_g: f.fiberG,
    sugar_g: f.sugarG,
    sodium_mg: f.sodiumMg,
    image_url: f.imageUrl,
    nutriscore_grade: f.nutriscoreGrade,
    ingredients_text: f.ingredientsText,
    serving_label: f.servingLabel,
    category: f.category,
    is_favorite: f.isFavorite,
    created_at: f.createdAt.toISOString(),
    updated_at: f.updatedAt.toISOString(),
  };
}

export const foodsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/search",
    {
      preHandler: [app.authenticate(["nutrition:read"]), limit("food-search", 120, 1)],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "Search foods across local DB, OpenFoodFacts, and USDA FoodData Central",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          q: z.string().default(""),
          source: z.enum(["all", "custom", "community", "openfoodfacts", "usda", "bls", "fatsecret", "swissfood"]).default("all"),
          region: z.string().max(8).optional(),
          remote: z
            .union([z.boolean(), z.enum(["true", "false"])])
            .optional()
            .transform((v) => v !== false && v !== "false"),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const { q, source, remote } = request.query;
      const [me] = await db
        .select({ foodRegion: users.foodRegion })
        .from(users)
        .where(eq(users.id, request.auth.userId))
        .limit(1);
      const region = request.query.region ?? me?.foodRegion ?? "world";
      const local = await searchLocalFoods(db, request.auth.userId, q, source);

      let externalSaved: (typeof foods.$inferSelect)[] = [];
      if (remote && q.trim().length >= 2 && source !== "custom" && source !== "bls") {
        const cfg = await getFoodProviderConfig();
        const tasks: Promise<Awaited<ReturnType<typeof searchOpenFoodFacts>>>[] = [];
        const term = q.trim();
        if (cfg.openfoodfacts.enabled && (source === "all" || source === "openfoodfacts")) {
          tasks.push(searchOpenFoodFacts(term, region));
        }
        if (cfg.usda.enabled && ((source === "all" && (region === "world" || region === "us" || region === "ca")) || source === "usda")) {
          tasks.push(searchUsdaFoods(term, cfg.usda.apiKey));
        }
        if (source === "all") {
          if (cfg.swissfood.enabled && ["de", "at", "ch"].includes(region)) {
            tasks.push(searchSwissFoods(term, "de"));
          }
          if (cfg.fatsecret.enabled) {
            tasks.push(searchFatSecret(term, cfg.fatsecret.clientId, cfg.fatsecret.clientSecret));
          }
        }
        const fetched = (await Promise.allSettled(tasks)).flatMap((r) =>
          r.status === "fulfilled" ? r.value : []
        );
        if (fetched.length > 0) {
          externalSaved = await cacheExternalFoods(db, fetched);
        }
      }

      const seen = new Set<string>();
      const merged = [];
      for (const item of await withFavorites(request.auth.userId, [...local, ...externalSaved])) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(serializeFood(item));
      }

      return { foods: merged, count: merged.length };
    }
  );

  app.get(
    "/barcode/:code",
    {
      preHandler: [app.authenticate(["nutrition:read"]), limit("barcode", 60, 1)],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "Look up a food product by barcode (local cache then OpenFoodFacts)",
        security: [{ bearerAuth: [] }],
        params: z.object({ code: z.string().min(4).max(64) }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const code = request.params.code.trim();
      const [local] = await db
        .select()
        .from(foods)
        .where(
          and(eq(foods.barcode, code), or(eq(foods.userId, request.auth.userId), isNull(foods.userId)))
        )
        // A user's own corrected copy wins over the shared entry
        .orderBy(sql`(${foods.userId} IS NULL)`, desc(foods.updatedAt))
        .limit(1);

      if (local) {
        if (local.source === "openfoodfacts" && !local.imageUrl) {
          try {
            const refreshed = await lookupOpenFoodFactsBarcode(code);
            if (refreshed) {
              const [updated] = await cacheExternalFoods(db, [refreshed]);
              if (updated) {
                const [food] = await withFavorites(request.auth.userId, [updated]);
                return reply.send({ food: serializeFood(food), cached: true });
              }
            }
          } catch {
            // Fall back to cached row silently
          }
        }
        const [food] = await withFavorites(request.auth.userId, [local]);
        return reply.send({ food: serializeFood(food), cached: true });
      }

      const [meRow] = await db
        .select({ foodRegion: users.foodRegion })
        .from(users)
        .where(eq(users.id, request.auth.userId))
        .limit(1);
      const remote = await lookupOpenFoodFactsBarcode(code, meRow?.foodRegion);
      if (!remote) {
        return reply.code(404).send({
          error: "barcode_not_found",
          message: `No product found for barcode "${code}".`,
        });
      }
      const [saved] = await cacheExternalFoods(db, [remote]);
      return reply.send({ food: serializeFood(saved), cached: false });
    }
  );

  app.get(
    "/:id",
    {
      preHandler: [app.authenticate(["nutrition:read"])],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "Get a food item detail page with image, metadata, and personal usage stats",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [food] = await withFavorites(
        request.auth.userId,
        await db
          .select()
          .from(foods)
          .where(
            and(
              eq(foods.id, request.params.id),
              or(eq(foods.userId, request.auth.userId), isNull(foods.userId))
            )
          )
          .limit(1)
      );

      if (!food) {
        return reply.code(404).send({ error: "not_found", message: "Food item not found." });
      }

      const [stats] = await db
        .select({
          usageCount: sql<number>`count(*)::int`,
          lastLoggedAt: sql<string | null>`max(${nutritionLogs.loggedAt})`,
        })
        .from(nutritionLogs)
        .where(
          and(
            eq(nutritionLogs.userId, request.auth.userId),
            eq(nutritionLogs.foodId, food.id)
          )
        );

      return reply.send({
        food: serializeFood(food),
        usage_count: stats?.usageCount ?? 0,
        last_logged_at: stats?.lastLoggedAt ? new Date(stats.lastLoggedAt).toISOString() : null,
      });
    }
  );

  app.get(
    "/",
    {
      preHandler: [app.authenticate(["nutrition:read"])],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "List user custom foods and favorites",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const db = getDb();
      const rows = await db
        .select()
        .from(foods)
        .where(or(eq(foods.userId, request.auth.userId), and(isNull(foods.userId), eq(foods.source, "custom"))))
        .orderBy(desc(foods.isFavorite), desc(foods.createdAt))
        .limit(100);
      const mine = await withFavorites(request.auth.userId, rows);
      return { foods: mine.sort((x, y) => Number(y.isFavorite) - Number(x.isFavorite)).map(serializeFood) };
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "Create a custom food item",
        security: [{ bearerAuth: [] }],
        body: CreateFoodSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const [created] = await db
        .insert(foods)
        .values({
          userId: request.auth.userId,
          source: "custom",
          name: b.name.trim(),
          brand: b.brand?.trim() || null,
          barcode: b.barcode?.trim() || null,
          servingSize: b.serving_size,
          servingUnit: b.serving_unit,
          caloriesKcal: b.calories_kcal,
          proteinG: b.protein_g,
          carbsG: b.carbs_g,
          fatG: b.fat_g,
          fiberG: b.fiber_g,
          sugarG: b.sugar_g,
          sodiumMg: b.sodium_mg,
          imageUrl: b.image_url?.trim() || null,
          nutriscoreGrade: b.nutriscore_grade?.trim().toLowerCase() || null,
          ingredientsText: b.ingredients_text?.trim() || null,
          servingLabel: b.serving_label?.trim() || null,
          category: b.category?.trim() || null,
          isFavorite: b.is_favorite ?? false,
        })
        .returning();
      return reply.code(201).send({ food: serializeFood(created) });
    }
  );

  app.post(
    "/community",
    {
      preHandler: [app.authenticate(["nutrition:write"]), limit("community-food", 60, 60)],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "Add a product missing from every database; shared with all users by barcode",
        security: [{ bearerAuth: [] }],
        body: CreateFoodSchema.extend({
          barcode: z.string().regex(/^\d{6,14}$/, "Barcode must be 6-14 digits."),
          image_url: z
            .string()
            .max(800_000)
            .regex(/^data:image\/(jpeg|png|webp);base64,/, "Photo must be a JPEG, PNG or WebP image.")
            .nullable()
            .optional(),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const [existing] = await db
        .select()
        .from(foods)
        .where(and(eq(foods.barcode, b.barcode), isNull(foods.userId)))
        .limit(1);
      if (existing) {
        return reply.code(409).send({
          error: "barcode_exists",
          message: "This barcode is already in the database.",
          food: serializeFood(existing),
        });
      }
      const [created] = await db
        .insert(foods)
        .values({
          userId: null,
          createdBy: request.auth.userId,
          source: "community",
          name: b.name.trim(),
          brand: b.brand?.trim() || null,
          barcode: b.barcode,
          servingSize: b.serving_size,
          servingUnit: b.serving_unit,
          caloriesKcal: b.calories_kcal,
          proteinG: b.protein_g,
          carbsG: b.carbs_g,
          fatG: b.fat_g,
          fiberG: b.fiber_g,
          sugarG: b.sugar_g,
          sodiumMg: b.sodium_mg,
          imageUrl: b.image_url ?? null,
          ingredientsText: b.ingredients_text?.trim() || null,
          servingLabel: b.serving_label?.trim() || null,
          category: b.category?.trim() || null,
        })
        .returning();
      return reply.code(201).send({ food: serializeFood(created) });
    }
  );

  app.put(
    "/:id",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "Update a custom food item or toggle favorite",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateFoodSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const [existing] = await db
        .select()
        .from(foods)
        .where(
          and(
            eq(foods.id, request.params.id),
            or(eq(foods.userId, request.auth.userId), isNull(foods.userId))
          )
        )
        .limit(1);

      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Food item not found." });
      }

      // Allow toggling is_favorite on global/cached foods, restrict other edits to owner
      const keys = Object.keys(b);
      const favOnly = keys.length === 1 && keys[0] === "is_favorite";
      const isCommunityAuthor =
        existing.source === "community" && existing.createdBy === request.auth.userId;
      if (existing.userId !== request.auth.userId && !isCommunityAuthor && !favOnly) {
        return reply.code(403).send({
          error: "forbidden",
          message: "Only custom foods you created can be edited.",
        });
      }

      if (existing.userId === null && b.is_favorite !== undefined) {
        await setSharedFavorite(request.auth.userId, existing.id, b.is_favorite);
        if (favOnly) return reply.send({ food: serializeFood({ ...existing, isFavorite: b.is_favorite }) });
      }

      const updates: Partial<typeof foods.$inferInsert> = { updatedAt: new Date() };
      if (b.name !== undefined) updates.name = b.name.trim();
      if (b.brand !== undefined) updates.brand = b.brand;
      if (b.barcode !== undefined) updates.barcode = b.barcode;
      if (b.serving_size !== undefined) updates.servingSize = b.serving_size;
      if (b.serving_unit !== undefined) updates.servingUnit = b.serving_unit;
      if (b.calories_kcal !== undefined) updates.caloriesKcal = b.calories_kcal;
      if (b.protein_g !== undefined) updates.proteinG = b.protein_g;
      if (b.carbs_g !== undefined) updates.carbsG = b.carbs_g;
      if (b.fat_g !== undefined) updates.fatG = b.fat_g;
      if (b.fiber_g !== undefined) updates.fiberG = b.fiber_g;
      if (b.sugar_g !== undefined) updates.sugarG = b.sugar_g;
      if (b.sodium_mg !== undefined) updates.sodiumMg = b.sodium_mg;
      if (b.image_url !== undefined) updates.imageUrl = b.image_url;
      if (b.nutriscore_grade !== undefined) updates.nutriscoreGrade = b.nutriscore_grade?.toLowerCase() ?? null;
      if (b.ingredients_text !== undefined) updates.ingredientsText = b.ingredients_text;
      if (b.serving_label !== undefined) updates.servingLabel = b.serving_label;
      if (b.category !== undefined) updates.category = b.category;
      if (b.is_favorite !== undefined && existing.userId !== null) updates.isFavorite = b.is_favorite;

      const [updated] = await db
        .update(foods)
        .set(updates)
        .where(eq(foods.id, existing.id))
        .returning();
      const [food] = await withFavorites(request.auth.userId, [updated]);
      return reply.send({ food: serializeFood(food) });
    }
  );

  app.post(
    "/:id/correct",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary:
          "Correct wrong serving size or macros. Updates your own food in place; for shared foods saves a personal corrected copy that wins for you (same barcode).",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: z.object({
          serving_size: z.number().positive().max(100000),
          serving_unit: z.string().min(1).max(20),
          calories_kcal: z.number().min(0).max(100000),
          protein_g: z.number().min(0).max(10000),
          carbs_g: z.number().min(0).max(10000),
          fat_g: z.number().min(0).max(10000),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const uid = request.auth.userId;
      const [src] = await db
        .select()
        .from(foods)
        .where(and(eq(foods.id, request.params.id), or(eq(foods.userId, uid), isNull(foods.userId))))
        .limit(1);
      if (!src) {
        return reply.code(404).send({ error: "not_found", message: "Food item not found." });
      }
      const values = {
        servingSize: b.serving_size,
        servingUnit: b.serving_unit.trim(),
        caloriesKcal: b.calories_kcal,
        proteinG: b.protein_g,
        carbsG: b.carbs_g,
        fatG: b.fat_g,
        servingLabel: null,
        updatedAt: new Date(),
      };
      const own = src.userId === uid || (src.source === "community" && src.createdBy === uid);
      if (own) {
        const [updated] = await db.update(foods).set(values).where(eq(foods.id, src.id)).returning();
        return reply.send({ food: serializeFood(updated), copied: false });
      }
      // Reuse an existing personal correction of the same product if there is one
      const [mine] = src.barcode
        ? await db
            .select()
            .from(foods)
            .where(and(eq(foods.userId, uid), eq(foods.barcode, src.barcode)))
            .limit(1)
        : [];
      if (mine) {
        const [updated] = await db.update(foods).set(values).where(eq(foods.id, mine.id)).returning();
        return reply.send({ food: serializeFood(updated), copied: true });
      }
      const [created] = await db
        .insert(foods)
        .values({
          ...values,
          userId: uid,
          source: "custom",
          barcode: src.barcode,
          name: src.name,
          brand: src.brand,
          fiberG: src.fiberG,
          sugarG: src.sugarG,
          sodiumMg: src.sodiumMg,
          imageUrl: src.imageUrl,
          nutriscoreGrade: src.nutriscoreGrade,
          ingredientsText: src.ingredientsText,
          category: src.category,
        })
        .returning();
      return reply.code(201).send({ food: serializeFood(created), copied: true });
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition", "Foods"],
        summary: "Delete a custom food item",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(foods)
        .where(and(eq(foods.id, request.params.id), eq(foods.userId, request.auth.userId)))
        .returning({ id: foods.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Custom food not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );
};
