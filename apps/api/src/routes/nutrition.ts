import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, asc, desc, eq, gte, inArray, lt, lte, or } from "drizzle-orm";
import { z } from "zod";
import {
  AiParseTextSchema,
  CreateNutritionLogsSchema,
  IsoDateSchema,
  LogWaterSchema,
  MAX_MEAL_PHOTOS,
  MealSlotSchema,
  SetDayTypeSchema,
  UpdateNutritionLogSchema,
  UpsertNutritionGoalsSchema,
  addDaysIsoDate,
  round1,
  round2,
  type ActiveDayType,
  type MealSlot,
} from "@anvil/shared";
import { getDb, type Database } from "../db/client.js";
import {
  dailyDayTypes,
  friendships,
  nutritionGoals,
  nutritionLogs,
  users,
  healthConnectDaily,
  waterLogs,
  workouts,
} from "../db/schema.js";
import { getConfig } from "../config.js";
import { hit, limit } from "../services/rate-limit.js";
import { daySpan, userToday, workoutDay } from "../services/local-day.js";
import { getBlockedPeerIds } from "../services/moderation.js";
import { languageName, parseMealWithAi, resolveUserAiConfig } from "../services/ai-meal-parser.js";

function serializeGoal(g: typeof nutritionGoals.$inferSelect) {
  return {
    day_type: g.dayType,
    calories_kcal: g.caloriesKcal,
    protein_g: g.proteinG,
    carbs_g: g.carbsG,
    fat_g: g.fatG,
    fiber_g: g.fiberG,
    sugar_g: g.sugarG,
    sodium_mg: g.sodiumMg,
    water_ml: g.waterMl,
  };
}

function serializeLog(l: typeof nutritionLogs.$inferSelect) {
  return {
    id: l.id,
    logged_date: l.loggedDate,
    logged_at: l.loggedAt.toISOString(),
    meal_slot: l.mealSlot,
    entry_type: l.entryType,
    food_id: l.foodId,
    recipe_id: l.recipeId,
    name: l.name,
    brand: l.brand,
    quantity: l.quantity,
    serving_size: l.servingSize,
    serving_unit: l.servingUnit,
    calories_kcal: l.caloriesKcal,
    protein_g: l.proteinG,
    carbs_g: l.carbsG,
    fat_g: l.fatG,
    fiber_g: l.fiberG,
    sugar_g: l.sugarG,
    sodium_mg: l.sodiumMg,
    notes: l.notes,
    ai_metadata: l.aiMetadata,
    created_at: l.createdAt.toISOString(),
  };
}

async function resolveBaseGoal(db: Database, userId: string, date: string) {
  const [userRow] = await db
    .select({ nutritionTargetMode: users.nutritionTargetMode })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const targetMode: "same" | "split" =
    userRow?.nutritionTargetMode === "same" ? "same" : "split";

  const goalRows = await db
    .select()
    .from(nutritionGoals)
    .where(eq(nutritionGoals.userId, userId));
  const goalMap = new Map(goalRows.map((g) => [g.dayType, g]));

  const fallback = {
    dayType: "default" as const,
    caloriesKcal: 2200,
    proteinG: 165,
    carbsG: 220,
    fatG: 73,
    fiberG: 30,
    sugarG: 50,
    sodiumMg: 2300,
    waterMl: 3000,
  };

  if (targetMode === "same") {
    const chosen =
      goalMap.get("default") ??
      goalMap.get("training") ??
      goalMap.get("rest") ??
      fallback;
    return {
      target_mode: "same" as const,
      day_type: "rest" as ActiveDayType,
      day_type_source: "default" as const,
      target: {
        calories_kcal: chosen.caloriesKcal,
        protein_g: chosen.proteinG,
        carbs_g: chosen.carbsG,
        fat_g: chosen.fatG,
        fiber_g: chosen.fiberG,
        sugar_g: chosen.sugarG,
        sodium_mg: chosen.sodiumMg,
        water_ml: chosen.waterMl,
      },
    };
  }

  const [override] = await db
    .select()
    .from(dailyDayTypes)
    .where(and(eq(dailyDayTypes.userId, userId), eq(dailyDayTypes.date, date)))
    .limit(1);

  let effectiveDayType: ActiveDayType = "rest";
  let source: "override" | "auto_workout" | "default" = "default";

  if (override) {
    effectiveDayType = override.dayType;
    source = "override";
  } else {
    const span = daySpan(date, date);
    const near = await db
      .select({ startTime: workouts.startTime, endTime: workouts.endTime, timeZone: workouts.timeZone })
      .from(workouts)
      .where(
        and(
          eq(workouts.userId, userId),
          eq(workouts.status, "completed"),
          gte(workouts.startTime, span.gte),
          lt(workouts.startTime, span.lt)
        )
      );
    if (near.some((w) => workoutDay(w) === date)) {
      effectiveDayType = "training";
      source = "auto_workout";
    } else {
      effectiveDayType = "rest";
    }
  }

  const chosen = goalMap.get(effectiveDayType) ?? goalMap.get("default") ?? fallback;

  return {
    target_mode: "split" as const,
    day_type: effectiveDayType,
    day_type_source: source,
    target: {
      calories_kcal: chosen.caloriesKcal,
      protein_g: chosen.proteinG,
      carbs_g: chosen.carbsG,
      fat_g: chosen.fatG,
      fiber_g: chosen.fiberG,
      sugar_g: chosen.sugarG,
      sodium_mg: chosen.sodiumMg,
      water_ml: chosen.waterMl,
    },
  };
}

/** Goal for a date, optionally topped up with Health Connect active calories (opt-in). */
async function resolveGoalForDate(db: Database, userId: string, date: string) {
  const base = await resolveBaseGoal(db, userId, date);
  const [u] = await db
    .select({ add: users.addBurnedCalories })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!u?.add) return { ...base, burned_calories_kcal: 0 };
  const [hc] = await db
    .select({ active: healthConnectDaily.activeCaloriesKcal })
    .from(healthConnectDaily)
    .where(and(eq(healthConnectDaily.userId, userId), eq(healthConnectDaily.recordedDate, date)))
    .limit(1);
  const burned = Math.max(0, Math.round(hc?.active ?? 0));
  return {
    ...base,
    burned_calories_kcal: burned,
    target: { ...base.target, calories_kcal: base.target.calories_kcal + burned },
  };
}

async function friendNutritionDay(db: Database, userId: string, date: string) {
  const rows = await db
    .select()
    .from(nutritionLogs)
    .where(and(eq(nutritionLogs.userId, userId), eq(nutritionLogs.loggedDate, date)))
    .orderBy(asc(nutritionLogs.loggedAt));
  const goal = await resolveGoalForDate(db, userId, date);
  const sum = (f: (e: (typeof rows)[number]) => number) => round1(rows.reduce((a, e) => a + f(e), 0));
  const meals: Record<MealSlot, Array<{ name: string; brand: string | null; calories_kcal: number; protein_g: number; carbs_g: number; fat_g: number }>> = {
    breakfast: [],
    lunch: [],
    dinner: [],
    snacks: [],
  };
  for (const e of rows) {
    meals[e.mealSlot].push({
      name: e.name,
      brand: e.brand,
      calories_kcal: Math.round(e.caloriesKcal),
      protein_g: round1(e.proteinG),
      carbs_g: round1(e.carbsG),
      fat_g: round1(e.fatG),
    });
  }
  return {
    date,
    target: goal.target,
    totals: {
      calories_kcal: sum((e) => e.caloriesKcal),
      protein_g: sum((e) => e.proteinG),
      carbs_g: sum((e) => e.carbsG),
      fat_g: sum((e) => e.fatG),
    },
    meals,
    entry_count: rows.length,
  };
}

async function sharingFriends(db: Database, me: string) {
  // Only people who follow each other: following a public profile alone needs nobody's consent
  const rel = await db
    .select()
    .from(friendships)
    .where(and(eq(friendships.status, "accepted"), eq(friendships.requesterId, me)));
  const back = await db
    .select({ id: friendships.requesterId })
    .from(friendships)
    .where(and(eq(friendships.status, "accepted"), eq(friendships.addresseeId, me)));
  const followers = new Set(back.map((r) => r.id));
  const ids = rel.map((r) => r.addresseeId).filter((id) => followers.has(id));
  if (ids.length === 0) return [];
  const blocked = new Set(await getBlockedPeerIds(me));
  const rows = await db
    .select({ id: users.id, displayName: users.displayName, username: users.username, avatarUrl: users.avatarUrl })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.shareNutrition, true)));
  return rows.filter((u) => !blocked.has(u.id));
}

export const nutritionRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/friends",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Nutrition", "Social"],
        summary: "Today's calories and macros of friends who share their nutrition",
        security: [{ bearerAuth: [] }],
        querystring: z.object({ date: IsoDateSchema.optional() }),
      },
    },
    async (request) => {
      const db = getDb();
      const date = request.query.date ?? (await userToday(request.auth.userId));
      const friends = await sharingFriends(db, request.auth.userId);
      const out = [];
      for (const f of friends) {
        const day = await friendNutritionDay(db, f.id, date);
        out.push({
          user: { id: f.id, display_name: f.displayName, username: f.username, avatar_url: f.avatarUrl },
          date,
          target: day.target,
          totals: day.totals,
          entry_count: day.entry_count,
        });
      }
      return { friends: out };
    }
  );

  app.get(
    "/friends/:userId",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Nutrition", "Social"],
        summary: "A friend's logged meals, calories and macros for a day (only if they share)",
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.uuid() }),
        querystring: z.object({ date: IsoDateSchema.optional() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const friends = await sharingFriends(db, request.auth.userId);
      const f = friends.find((x) => x.id === request.params.userId);
      if (!f) {
        return reply.code(403).send({
          error: "not_shared",
          message: "This friend doesn't share their nutrition with you.",
        });
      }
      const date = request.query.date ?? (await userToday(request.auth.userId));
      const day = await friendNutritionDay(db, f.id, date);
      return reply.send({
        user: { id: f.id, display_name: f.displayName, username: f.username, avatar_url: f.avatarUrl },
        ...day,
      });
    }
  );

  // Goals
  app.get(
    "/goals",
    {
      preHandler: [app.authenticate(["nutrition:read"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Get nutrition targets for default, training, and rest days",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const db = getDb();
      const rows = await db
        .select()
        .from(nutritionGoals)
        .where(eq(nutritionGoals.userId, request.auth.userId));
      return { goals: rows.map(serializeGoal) };
    }
  );

  app.put(
    "/goals",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Update daily nutrition targets (default, training, rest)",
        security: [{ bearerAuth: [] }],
        body: UpsertNutritionGoalsSchema,
      },
    },
    async (request) => {
      const db = getDb();
      const saved = [];
      for (const g of request.body.goals) {
        const [row] = await db
          .insert(nutritionGoals)
          .values({
            userId: request.auth.userId,
            dayType: g.day_type,
            caloriesKcal: g.calories_kcal,
            proteinG: g.protein_g,
            carbsG: g.carbs_g,
            fatG: g.fat_g,
            fiberG: g.fiber_g,
            sugarG: g.sugar_g,
            sodiumMg: g.sodium_mg,
            waterMl: Math.round(g.water_ml),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [nutritionGoals.userId, nutritionGoals.dayType],
            set: {
              caloriesKcal: g.calories_kcal,
              proteinG: g.protein_g,
              carbsG: g.carbs_g,
              fatG: g.fat_g,
              fiberG: g.fiber_g,
              sugarG: g.sugar_g,
              sodiumMg: g.sodium_mg,
              waterMl: Math.round(g.water_ml),
              updatedAt: new Date(),
            },
          })
          .returning();
        saved.push(serializeGoal(row));
      }
      return { goals: saved };
    }
  );

  const dayTypeRouteConfig = {
    preHandler: [app.authenticate(["nutrition:write"])],
    schema: {
      tags: ["Nutrition"],
      summary: "Override a specific date as training or rest day",
      security: [{ bearerAuth: [] }],
      body: SetDayTypeSchema,
    },
  };

  const handleSetDayType = async (request: {
    auth: { userId: string };
    body: { date: string; day_type: "training" | "rest" };
  }) => {
    const db = getDb();
    const { date, day_type } = request.body;
    const [row] = await db
      .insert(dailyDayTypes)
      .values({
        userId: request.auth.userId,
        date,
        dayType: day_type,
      })
      .onConflictDoUpdate({
        target: [dailyDayTypes.userId, dailyDayTypes.date],
        set: { dayType: day_type },
      })
      .returning();
    return { date: row.date, day_type: row.dayType };
  };

  app.put("/day-type", dayTypeRouteConfig, handleSetDayType);
  app.post("/day-type", dayTypeRouteConfig, handleSetDayType);

  // Logs
  app.get(
    "/logs",
    {
      preHandler: [app.authenticate(["nutrition:read"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Get itemized nutrition logs, daily totals, targets, and water intake",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          from: IsoDateSchema.optional(),
          to: IsoDateSchema.optional(),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const today = await userToday(request.auth.userId);
      const from = request.query.from ?? today;
      const to = request.query.to ?? from;

      const logRows = await db
        .select()
        .from(nutritionLogs)
        .where(
          and(
            eq(nutritionLogs.userId, request.auth.userId),
            gte(nutritionLogs.loggedDate, from),
            lte(nutritionLogs.loggedDate, to)
          )
        )
        .orderBy(asc(nutritionLogs.loggedDate), asc(nutritionLogs.loggedAt));

      const waterRows = await db
        .select()
        .from(waterLogs)
        .where(
          and(
            eq(waterLogs.userId, request.auth.userId),
            gte(waterLogs.loggedDate, from),
            lte(waterLogs.loggedDate, to)
          )
        )
        .orderBy(asc(waterLogs.loggedAt));

      const days: Record<string, unknown>[] = [];
      let cursor = from;
      let guard = 0;
      while (cursor <= to && guard < 366) {
        const dayEntries = logRows.filter((l) => l.loggedDate === cursor);
        const dayWater = waterRows.filter((w) => w.loggedDate === cursor);
        const goalInfo = await resolveGoalForDate(db, request.auth.userId, cursor);

        const totals = {
          calories_kcal: round1(dayEntries.reduce((s, e) => s + e.caloriesKcal, 0)),
          protein_g: round1(dayEntries.reduce((s, e) => s + e.proteinG, 0)),
          carbs_g: round1(dayEntries.reduce((s, e) => s + e.carbsG, 0)),
          fat_g: round1(dayEntries.reduce((s, e) => s + e.fatG, 0)),
          fiber_g: round1(dayEntries.reduce((s, e) => s + e.fiberG, 0)),
          sugar_g: round1(dayEntries.reduce((s, e) => s + e.sugarG, 0)),
          sodium_mg: round1(dayEntries.reduce((s, e) => s + e.sodiumMg, 0)),
          water_ml: dayWater.reduce((s, w) => s + w.amountMl, 0),
        };

        const meals: Record<MealSlot, ReturnType<typeof serializeLog>[]> = {
          breakfast: [],
          lunch: [],
          dinner: [],
          snacks: [],
        };
        for (const e of dayEntries) {
          meals[e.mealSlot].push(serializeLog(e));
        }

        days.push({
          date: cursor,
          ...goalInfo,
          totals,
          meals,
          water_logs: dayWater.map((w) => ({
            id: w.id,
            amount_ml: w.amountMl,
            logged_at: w.loggedAt.toISOString(),
          })),
        });

        cursor = addDaysIsoDate(cursor, 1);
        guard++;
      }

      return { from, to, days, entries: logRows.map(serializeLog) };
    }
  );

  app.post(
    "/logs",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Log one or multiple nutrition entries",
        security: [{ bearerAuth: [] }],
        body: CreateNutritionLogsSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const items = "entries" in request.body ? request.body.entries : [request.body];

      const inserted = await db
        .insert(nutritionLogs)
        .values(
          items.map((item) => ({
            userId: request.auth.userId,
            loggedDate: item.logged_date,
            loggedAt: item.logged_at ? new Date(item.logged_at) : new Date(),
            mealSlot: item.meal_slot,
            entryType: item.entry_type,
            foodId: item.food_id ?? null,
            recipeId: item.recipe_id ?? null,
            name: item.name.trim(),
            brand: item.brand ?? null,
            quantity: item.quantity,
            servingSize: item.serving_size,
            servingUnit: item.serving_unit,
            caloriesKcal: item.calories_kcal,
            proteinG: item.protein_g,
            carbsG: item.carbs_g,
            fatG: item.fat_g,
            fiberG: item.fiber_g,
            sugarG: item.sugar_g,
            sodiumMg: item.sodium_mg,
            notes: item.notes ?? null,
            aiMetadata: item.ai_metadata ?? null,
          }))
        )
        .returning();

      return reply.code(201).send({
        entries: inserted.map(serializeLog),
        entry: serializeLog(inserted[0]),
      });
    }
  );

  app.patch(
    "/logs/:id",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Update a nutrition log entry (automatically scales macros if only quantity changes)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateNutritionLogSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(nutritionLogs)
        .where(and(eq(nutritionLogs.id, request.params.id), eq(nutritionLogs.userId, request.auth.userId)))
        .limit(1);
      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Log entry not found." });
      }

      const b = request.body;
      const updates: Partial<typeof nutritionLogs.$inferInsert> = {};
      if (b.logged_date !== undefined) updates.loggedDate = b.logged_date;
      if (b.meal_slot !== undefined) updates.mealSlot = b.meal_slot;
      if (b.name !== undefined) updates.name = b.name.trim();
      if (b.notes !== undefined) updates.notes = b.notes;

      if (b.quantity !== undefined && b.calories_kcal === undefined && existing.quantity > 0) {
        const ratio = b.quantity / existing.quantity;
        updates.quantity = b.quantity;
        updates.caloriesKcal = round2(existing.caloriesKcal * ratio);
        updates.proteinG = round2(existing.proteinG * ratio);
        updates.carbsG = round2(existing.carbsG * ratio);
        updates.fatG = round2(existing.fatG * ratio);
        updates.fiberG = round2(existing.fiberG * ratio);
        updates.sugarG = round2(existing.sugarG * ratio);
        updates.sodiumMg = round2(existing.sodiumMg * ratio);
      } else {
        if (b.quantity !== undefined) updates.quantity = b.quantity;
        if (b.calories_kcal !== undefined) updates.caloriesKcal = b.calories_kcal;
        if (b.protein_g !== undefined) updates.proteinG = b.protein_g;
        if (b.carbs_g !== undefined) updates.carbsG = b.carbs_g;
        if (b.fat_g !== undefined) updates.fatG = b.fat_g;
        if (b.fiber_g !== undefined) updates.fiberG = b.fiber_g;
        if (b.sugar_g !== undefined) updates.sugarG = b.sugar_g;
        if (b.sodium_mg !== undefined) updates.sodiumMg = b.sodium_mg;
      }

      const [updated] = await db
        .update(nutritionLogs)
        .set(updates)
        .where(eq(nutritionLogs.id, existing.id))
        .returning();
      return reply.send({ entry: serializeLog(updated) });
    }
  );

  app.delete(
    "/logs/:id",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Delete a nutrition log entry",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(nutritionLogs)
        .where(and(eq(nutritionLogs.id, request.params.id), eq(nutritionLogs.userId, request.auth.userId)))
        .returning({ id: nutritionLogs.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Log entry not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );

  // Summary & habits analytics
  app.get(
    "/summary",
    {
      preHandler: [app.authenticate(["nutrition:read"])],
      schema: {
        tags: ["Nutrition", "Analytics"],
        summary: "Get multi-day nutrition averages, macro adherence, eating patterns, and calorie trends",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          days: z.coerce.number().int().min(1).max(365).default(30),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const days = request.query.days;
      const endDate = await userToday(request.auth.userId);
      const startDate = addDaysIsoDate(endDate, -(days - 1));

      const logRows = await db
        .select()
        .from(nutritionLogs)
        .where(
          and(
            eq(nutritionLogs.userId, request.auth.userId),
            gte(nutritionLogs.loggedDate, startDate),
            lte(nutritionLogs.loggedDate, endDate)
          )
        );

      const waterRows = await db
        .select()
        .from(waterLogs)
        .where(
          and(
            eq(waterLogs.userId, request.auth.userId),
            gte(waterLogs.loggedDate, startDate),
            lte(waterLogs.loggedDate, endDate)
          )
        );

      const goalRows = await db
        .select()
        .from(nutritionGoals)
        .where(eq(nutritionGoals.userId, request.auth.userId));
      const defaultGoal = goalRows.find((g) => g.dayType === "default") ?? {
        caloriesKcal: 2200,
        proteinG: 165,
        carbsG: 220,
        fatG: 73,
      };

      const dailyTotalsMap = new Map<
        string,
        { cal: number; pro: number; carb: number; fat: number; fiber: number; sugar: number; sodium: number; water: number }
      >();

      const slotCalories: Record<MealSlot, number> = {
        breakfast: 0,
        lunch: 0,
        dinner: 0,
        snacks: 0,
      };

      for (const l of logRows) {
        const cur = dailyTotalsMap.get(l.loggedDate) ?? {
          cal: 0, pro: 0, carb: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, water: 0,
        };
        cur.cal += l.caloriesKcal;
        cur.pro += l.proteinG;
        cur.carb += l.carbsG;
        cur.fat += l.fatG;
        cur.fiber += l.fiberG;
        cur.sugar += l.sugarG;
        cur.sodium += l.sodiumMg;
        dailyTotalsMap.set(l.loggedDate, cur);
        slotCalories[l.mealSlot] += l.caloriesKcal;
      }

      for (const w of waterRows) {
        const cur = dailyTotalsMap.get(w.loggedDate) ?? {
          cal: 0, pro: 0, carb: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, water: 0,
        };
        cur.water += w.amountMl;
        dailyTotalsMap.set(w.loggedDate, cur);
      }

      const loggedDaysCount = Array.from(dailyTotalsMap.values()).filter((d) => d.cal > 0).length;
      const denom = Math.max(1, loggedDaysCount);

      const sumAll = Array.from(dailyTotalsMap.values()).reduce(
        (acc, d) => ({
          cal: acc.cal + d.cal,
          pro: acc.pro + d.pro,
          carb: acc.carb + d.carb,
          fat: acc.fat + d.fat,
          fiber: acc.fiber + d.fiber,
          sugar: acc.sugar + d.sugar,
          sodium: acc.sodium + d.sodium,
          water: acc.water + d.water,
        }),
        { cal: 0, pro: 0, carb: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, water: 0 }
      );

      const daysWithinCalorieTarget = Array.from(dailyTotalsMap.values()).filter(
        (d) => d.cal > 0 && Math.abs(d.cal - defaultGoal.caloriesKcal) <= defaultGoal.caloriesKcal * 0.1
      ).length;
      const daysHitProtein = Array.from(dailyTotalsMap.values()).filter(
        (d) => d.cal > 0 && d.pro >= defaultGoal.proteinG * 0.9
      ).length;

      const totalSlotCal = Math.max(
        1,
        slotCalories.breakfast + slotCalories.lunch + slotCalories.dinner + slotCalories.snacks
      );

      const trend = [];
      for (let i = 0; i < days; i++) {
        const date = addDaysIsoDate(startDate, i);
        const d = dailyTotalsMap.get(date);
        trend.push({
          date,
          calories_kcal: round1(d?.cal ?? 0),
          protein_g: round1(d?.pro ?? 0),
          carbs_g: round1(d?.carb ?? 0),
          fat_g: round1(d?.fat ?? 0),
          water_ml: d?.water ?? 0,
        });
      }

      return {
        range_days: days,
        start_date: startDate,
        end_date: endDate,
        logged_days: loggedDaysCount,
        averages: {
          calories_kcal: round1(sumAll.cal / denom),
          protein_g: round1(sumAll.pro / denom),
          carbs_g: round1(sumAll.carb / denom),
          fat_g: round1(sumAll.fat / denom),
          fiber_g: round1(sumAll.fiber / denom),
          sugar_g: round1(sumAll.sugar / denom),
          sodium_mg: round1(sumAll.sodium / denom),
          water_ml: Math.round(sumAll.water / Math.max(1, dailyTotalsMap.size)),
        },
        adherence: {
          calorie_target_pct:
            loggedDaysCount > 0 ? Math.round((daysWithinCalorieTarget / loggedDaysCount) * 100) : 0,
          protein_target_pct:
            loggedDaysCount > 0 ? Math.round((daysHitProtein / loggedDaysCount) * 100) : 0,
          logging_consistency_pct: Math.round((loggedDaysCount / days) * 100),
        },
        meal_distribution_pct: {
          breakfast: Math.round((slotCalories.breakfast / totalSlotCal) * 100),
          lunch: Math.round((slotCalories.lunch / totalSlotCal) * 100),
          dinner: Math.round((slotCalories.dinner / totalSlotCal) * 100),
          snacks: Math.round((slotCalories.snacks / totalSlotCal) * 100),
        },
        daily_trend: trend,
      };
    }
  );

  // Water tracking
  app.get(
    "/water",
    {
      preHandler: [app.authenticate(["nutrition:read"])],
      schema: {
        tags: ["Nutrition"],
        summary: "List water logs for a date",
        security: [{ bearerAuth: [] }],
        querystring: z.object({ date: IsoDateSchema.optional() }),
      },
    },
    async (request) => {
      const db = getDb();
      const date = request.query.date ?? (await userToday(request.auth.userId));
      const rows = await db
        .select()
        .from(waterLogs)
        .where(and(eq(waterLogs.userId, request.auth.userId), eq(waterLogs.loggedDate, date)))
        .orderBy(desc(waterLogs.loggedAt));
      return {
        date,
        total_ml: rows.reduce((s, r) => s + r.amountMl, 0),
        logs: rows.map((r) => ({
          id: r.id,
          amount_ml: r.amountMl,
          logged_date: r.loggedDate,
          logged_at: r.loggedAt.toISOString(),
        })),
      };
    }
  );

  app.post(
    "/water",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Log water intake",
        security: [{ bearerAuth: [] }],
        body: LogWaterSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [created] = await db
        .insert(waterLogs)
        .values({
          userId: request.auth.userId,
          loggedDate: request.body.logged_date,
          amountMl: request.body.amount_ml,
        })
        .returning();
      return reply.code(201).send({
        log: {
          id: created.id,
          amount_ml: created.amountMl,
          logged_date: created.loggedDate,
          logged_at: created.loggedAt.toISOString(),
        },
      });
    }
  );

  app.delete(
    "/water/:id",
    {
      preHandler: [app.authenticate(["nutrition:write"])],
      schema: {
        tags: ["Nutrition"],
        summary: "Delete a water log entry",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(waterLogs)
        .where(and(eq(waterLogs.id, request.params.id), eq(waterLogs.userId, request.auth.userId)))
        .returning({ id: waterLogs.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Water log not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );

  // AI Meal Parser (supports both JSON and multipart image upload)
  app.post(
    "/ai-parse",
    {
      bodyLimit: 15 * 1024 * 1024,
      preHandler: [app.authenticate(["nutrition:write"]), limit("ai", 15, 1)],
      schema: {
        tags: ["Nutrition", "AI"],
        summary: "Parse meal text or photo into structured editable macro entries",
        description:
          "Supports JSON ({ text, images: [{ base64, mime_type }], meal_slot, logged_date, auto_log }) or multipart/form-data with up to 6 'image' files, all of one meal. Uses user's configured Gemini, OpenAI-compatible, or Ollama provider.",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      let text: string | undefined;
      const images: Array<{ base64: string; mimeType: string }> = [];
      let mealSlot: MealSlot = "lunch";
      let loggedDate = await userToday(request.auth.userId);
      let autoLog = false;

      if (request.isMultipart()) {
        const parts = request.parts({ limits: { files: MAX_MEAL_PHOTOS } });
        let size = 0;
        for await (const part of parts) {
          if (part.type === "file") {
            const buf = await part.toBuffer();
            size += buf.length;
            if (size > 12 * 1024 * 1024) {
              return reply.code(413).send({ error: "too_large", message: "These photos are too large together. Send fewer or smaller ones." });
            }
            images.push({ base64: buf.toString("base64"), mimeType: part.mimetype || "image/jpeg" });
          } else {
            const val = String(part.value ?? "");
            if (part.fieldname === "text" && val.trim()) text = val.trim();
            else if (part.fieldname === "meal_slot" && MealSlotSchema.safeParse(val).success) {
              mealSlot = val as MealSlot;
            } else if (part.fieldname === "logged_date" && IsoDateSchema.safeParse(val).success) {
              loggedDate = val;
            } else if (part.fieldname === "auto_log") {
              autoLog = val === "true" || val === "1";
            }
          }
        }
      } else {
        const parsed = AiParseTextSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return reply.code(400).send({
            error: "validation_error",
            message: "Invalid AI meal parse payload.",
            details: parsed.error.issues,
          });
        }
        text = parsed.data.text;
        if (parsed.data.image_base64) {
          images.push({ base64: parsed.data.image_base64, mimeType: parsed.data.image_mime_type || "image/jpeg" });
        }
        for (const i of parsed.data.images ?? []) images.push({ base64: i.base64, mimeType: i.mime_type });
        mealSlot = parsed.data.meal_slot;
        loggedDate = parsed.data.logged_date ?? loggedDate;
        autoLog = parsed.data.auto_log;
      }

      if (!text && images.length === 0) {
        return reply.code(400).send({
          error: "missing_input",
          message: "Provide either a meal description text or an image.",
        });
      }

      const db = getDb();
      const aiConfig = await resolveUserAiConfig(db, request.auth.userId);
      const daily = getConfig().AI_DAILY_LIMIT;
      if (aiConfig.source !== "user" && hit(`ai-day:${request.auth.userId}`, daily, 24 * 60)) {
        return reply.code(429).send({
          error: "ai_daily_limit",
          message: `You have reached today's limit of ${daily} AI meals. Add your own AI key in Settings for more.`,
        });
      }
      const result = await parseMealWithAi(aiConfig, {
        text,
        images,
        language: languageName(request.headers["accept-language"]),
      });

      let savedEntries = null;
      if (autoLog && result.items.length > 0) {
        const inserted = await db
          .insert(nutritionLogs)
          .values(
            result.items.map((item) => ({
              userId: request.auth.userId,
              loggedDate,
              mealSlot,
              entryType: "ai_parsed" as const,
              name: item.name,
              quantity: item.quantity,
              servingSize: item.serving_size,
              servingUnit: item.serving_unit,
              caloriesKcal: item.calories_kcal,
              proteinG: item.protein_g,
              carbsG: item.carbs_g,
              fatG: item.fat_g,
              fiberG: item.fiber_g,
              sugarG: item.sugar_g,
              sodiumMg: item.sodium_mg,
              aiMetadata: {
                provider: result.provider,
                model: result.model,
                confidence: item.confidence ?? null,
                prompt_text: text ?? null,
              },
            }))
          )
          .returning();
        savedEntries = inserted.map(serializeLog);
      }

      return reply.send({
        provider: result.provider,
        model: result.model,
        meal_slot: mealSlot,
        logged_date: loggedDate,
        items: result.items,
        auto_logged: autoLog,
        saved_entries: savedEntries,
      });
    }
  );
};
