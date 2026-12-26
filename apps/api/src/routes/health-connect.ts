import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { IsoDateSchema, addDaysIsoDate } from "@anvil/shared";
import { userToday } from "../services/local-day.js";
import { getDb } from "../db/client.js";
import { bodyMetrics, healthConnectDaily } from "../db/schema.js";

const HealthConnectDayInputSchema = z.object({
  date: IsoDateSchema,
  steps: z.number().int().min(0).max(200_000).default(0),
  active_calories_kcal: z.number().min(0).max(25_000).default(0),
  total_calories_kcal: z.number().min(0).max(30_000).default(0),
  sleep_minutes: z.number().int().min(0).max(1440).default(0),
  resting_heart_rate_bpm: z.number().int().min(25).max(220).nullable().optional(),
  avg_heart_rate_bpm: z.number().int().min(25).max(240).nullable().optional(),
  max_heart_rate_bpm: z.number().int().min(25).max(250).nullable().optional(),
  distance_meters: z.number().min(0).max(500_000).default(0),
  source: z.string().max(64).optional(),
});

const HealthConnectWeightInputSchema = z.object({
  date: IsoDateSchema,
  weight_kg: z.number().min(10).max(500),
  body_fat_pct: z.number().min(1).max(75).nullable().optional(),
});

const SyncBodySchema = z.object({
  days: z.array(HealthConnectDayInputSchema).max(90).default([]),
  weights: z.array(HealthConnectWeightInputSchema).max(90).default([]),
});

function serializeDaily(r: typeof healthConnectDaily.$inferSelect) {
  return {
    date: r.recordedDate,
    steps: r.steps,
    active_calories_kcal: Math.round(r.activeCaloriesKcal),
    total_calories_kcal: Math.round(r.totalCaloriesKcal),
    sleep_minutes: r.sleepMinutes,
    resting_heart_rate_bpm: r.restingHeartRateBpm,
    avg_heart_rate_bpm: r.avgHeartRateBpm,
    max_heart_rate_bpm: r.maxHeartRateBpm,
    distance_meters: Math.round(r.distanceMeters),
    source: r.source,
    synced_at: r.syncedAt.toISOString(),
  };
}

export const healthConnectRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.post(
    "/sync",
    {
      preHandler: [app.authenticate(["metrics:write"])],
      schema: {
        tags: ["Health Connect"],
        summary: "Upsert daily Health Connect activity, sleep, HR, and body weight samples",
        security: [{ bearerAuth: [] }],
        body: SyncBodySchema,
      },
    },
    async (request) => {
      const db = getDb();
      const userId = request.auth.userId;
      const now = new Date();
      let syncedDays = 0;
      let syncedWeights = 0;

      for (const d of request.body.days) {
        await db
          .insert(healthConnectDaily)
          .values({
            userId,
            recordedDate: d.date,
            steps: d.steps,
            activeCaloriesKcal: d.active_calories_kcal,
            totalCaloriesKcal: d.total_calories_kcal,
            sleepMinutes: d.sleep_minutes,
            restingHeartRateBpm: d.resting_heart_rate_bpm ?? null,
            avgHeartRateBpm: d.avg_heart_rate_bpm ?? null,
            maxHeartRateBpm: d.max_heart_rate_bpm ?? null,
            distanceMeters: d.distance_meters,
            source: d.source ?? "health_connect",
            syncedAt: now,
          })
          .onConflictDoUpdate({
            target: [healthConnectDaily.userId, healthConnectDaily.recordedDate],
            set: {
              steps: d.steps,
              activeCaloriesKcal: d.active_calories_kcal,
              totalCaloriesKcal: d.total_calories_kcal,
              sleepMinutes: d.sleep_minutes,
              restingHeartRateBpm: d.resting_heart_rate_bpm ?? null,
              avgHeartRateBpm: d.avg_heart_rate_bpm ?? null,
              maxHeartRateBpm: d.max_heart_rate_bpm ?? null,
              distanceMeters: d.distance_meters,
              source: d.source ?? "health_connect",
              syncedAt: now,
            },
          });
        syncedDays++;
      }

      for (const w of request.body.weights) {
        const existing = await db
          .select({ id: bodyMetrics.id, weightKg: bodyMetrics.weightKg })
          .from(bodyMetrics)
          .where(
            and(
              eq(bodyMetrics.userId, userId),
              eq(bodyMetrics.recordedDate, w.date),
              sql`${bodyMetrics.weightKg} IS NOT NULL`
            )
          )
          .limit(5);

        const isDup = existing.some(
          (row) => row.weightKg !== null && Math.abs(row.weightKg - w.weight_kg) < 0.05
        );
        if (!isDup) {
          await db.insert(bodyMetrics).values({
            userId,
            recordedDate: w.date,
            weightKg: Math.round(w.weight_kg * 100) / 100,
            bodyFatPct: w.body_fat_pct ?? null,
            notes: "Synced from Health Connect",
          });
          syncedWeights++;
        }
      }

      return {
        synced_days: syncedDays,
        synced_weights: syncedWeights,
        synced_at: now.toISOString(),
      };
    }
  );

  app.get(
    "/summary",
    {
      preHandler: [app.authenticate(["metrics:read"])],
      schema: {
        tags: ["Health Connect"],
        summary: "Get synced Health Connect daily metrics and period averages",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          days: z.coerce.number().int().min(1).max(90).default(7),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const today = await userToday(request.auth.userId);
      const fromDate = addDaysIsoDate(today, -(request.query.days - 1));

      const rows = await db
        .select()
        .from(healthConnectDaily)
        .where(
          and(
            eq(healthConnectDaily.userId, request.auth.userId),
            gte(healthConnectDaily.recordedDate, fromDate)
          )
        )
        .orderBy(desc(healthConnectDaily.recordedDate));

      const serialized = rows.map(serializeDaily);
      const todayRow = serialized.find((r) => r.date === today) ?? serialized[0] ?? null;

      const avg = (arr: number[]) =>
        arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;

      const rhrValues = serialized
        .map((r) => r.resting_heart_rate_bpm)
        .filter((v): v is number => v !== null && v > 0);
      const sleepValues = serialized.map((r) => r.sleep_minutes).filter((v) => v > 0);

      const lastSynced = serialized.length > 0
        ? serialized.reduce((max, r) => (r.synced_at > max ? r.synced_at : max), serialized[0].synced_at)
        : null;

      return {
        today: todayRow,
        days: serialized,
        last_synced_at: lastSynced,
        averages: {
          steps: avg(serialized.map((r) => r.steps)),
          active_calories_kcal: avg(serialized.map((r) => r.active_calories_kcal)),
          sleep_minutes: avg(sleepValues),
          resting_heart_rate_bpm: rhrValues.length > 0 ? avg(rhrValues) : null,
        },
      };
    }
  );
};
