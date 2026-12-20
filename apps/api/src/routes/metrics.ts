import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { z } from "zod";
import { CreateBodyMetricSchema, IsoDateSchema } from "@ironspark/shared";
import { getDb } from "../db/client.js";
import { bodyMetrics } from "../db/schema.js";

function serializeMetric(m: typeof bodyMetrics.$inferSelect) {
  return {
    id: m.id,
    recorded_date: m.recordedDate,
    recorded_at: m.recordedAt.toISOString(),
    weight_kg: m.weightKg,
    body_fat_pct: m.bodyFatPct,
    chest_cm: m.chestCm,
    waist_cm: m.waistCm,
    hips_cm: m.hipsCm,
    bicep_left_cm: m.bicepLeftCm,
    bicep_right_cm: m.bicepRightCm,
    thigh_left_cm: m.thighLeftCm,
    thigh_right_cm: m.thighRightCm,
    calf_cm: m.calfCm,
    shoulders_cm: m.shouldersCm,
    neck_cm: m.neckCm,
    notes: m.notes,
  };
}

export const metricsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/body",
    {
      preHandler: [app.authenticate(["metrics:read"])],
      schema: {
        tags: ["Body Metrics"],
        summary: "List body weight, body fat %, and circumference measurement logs",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          from: IsoDateSchema.optional(),
          to: IsoDateSchema.optional(),
          limit: z.coerce.number().int().min(1).max(365).default(90),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const { from, to, limit } = request.query;
      const conds = [eq(bodyMetrics.userId, request.auth.userId)];
      if (from) conds.push(gte(bodyMetrics.recordedDate, from));
      if (to) conds.push(lte(bodyMetrics.recordedDate, to));

      const rows = await db
        .select()
        .from(bodyMetrics)
        .where(and(...conds))
        .orderBy(desc(bodyMetrics.recordedDate), desc(bodyMetrics.recordedAt))
        .limit(limit);

      return { metrics: rows.map(serializeMetric), count: rows.length };
    }
  );

  app.post(
    "/body",
    {
      preHandler: [app.authenticate(["metrics:write"])],
      schema: {
        tags: ["Body Metrics"],
        summary: "Log body weight, body fat %, and/or measurements",
        security: [{ bearerAuth: [] }],
        body: CreateBodyMetricSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const [created] = await db
        .insert(bodyMetrics)
        .values({
          userId: request.auth.userId,
          recordedDate: b.recorded_date,
          recordedAt: b.recorded_at ? new Date(b.recorded_at) : new Date(),
          weightKg: b.weight_kg ?? null,
          bodyFatPct: b.body_fat_pct ?? null,
          chestCm: b.chest_cm ?? null,
          waistCm: b.waist_cm ?? null,
          hipsCm: b.hips_cm ?? null,
          bicepLeftCm: b.bicep_left_cm ?? null,
          bicepRightCm: b.bicep_right_cm ?? null,
          thighLeftCm: b.thigh_left_cm ?? null,
          thighRightCm: b.thigh_right_cm ?? null,
          calfCm: b.calf_cm ?? null,
          shouldersCm: b.shoulders_cm ?? null,
          neckCm: b.neck_cm ?? null,
          notes: b.notes ?? null,
        })
        .returning();

      return reply.code(201).send({ metric: serializeMetric(created) });
    }
  );

  app.delete(
    "/body/:id",
    {
      preHandler: [app.authenticate(["metrics:write"])],
      schema: {
        tags: ["Body Metrics"],
        summary: "Delete a body metric log entry",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(bodyMetrics)
        .where(and(eq(bodyMetrics.id, request.params.id), eq(bodyMetrics.userId, request.auth.userId)))
        .returning({ id: bodyMetrics.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Body metric entry not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );
};
