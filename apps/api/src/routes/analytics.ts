import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { addDaysIsoDate, round1, todayIsoDate } from "@anvil/shared";
import { getDb } from "../db/client.js";
import { buildYearReview, MIN_WORKOUTS, reviewSeason, reviewYears } from "../services/year-review.js";
import {
  bodyMetrics,
  exercises,
  nutritionLogs,
  workoutExercises,
  workoutSets,
  workouts,
} from "../db/schema.js";

export const analyticsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  const timeZoneQuery = z.object({ tz: z.string().max(64).default("UTC") });

  app.get(
    "/years",
    {
      preHandler: [app.authenticate(["analytics:read"])],
      schema: {
        tags: ["Analytics"],
        summary: "Years with enough workouts for a year in review; the current year is added in mid December",
        security: [{ bearerAuth: [] }],
        querystring: timeZoneQuery,
      },
    },
    async (request) => {
      const season = reviewSeason();
      const thisYear = new Date().getUTCFullYear();
      const years = (await reviewYears(request.auth.userId, request.query.tz))
        .filter((y) => y.workouts >= MIN_WORKOUTS && (y.year < thisYear || y.year === season))
        .sort((a, b) => b.year - a.year);
      return { years, season: years.some((y) => y.year === season) ? season : null };
    }
  );

  app.get(
    "/years/:year",
    {
      preHandler: [app.authenticate(["analytics:read"])],
      schema: {
        tags: ["Analytics"],
        summary: "Year in review: totals, favourite exercises, muscles, rhythm, records and nutrition",
        security: [{ bearerAuth: [] }],
        params: z.object({ year: z.coerce.number().int().min(1970).max(2200) }),
        querystring: timeZoneQuery,
      },
    },
    async (request, reply) => {
      const review = await buildYearReview(request.auth.userId, request.params.year, request.query.tz);
      if (!review) return reply.code(404).send({ error: "not_found", message: "Not enough workouts in that year." });
      return reply.send(review);
    }
  );

  app.get(
    "/unified",
    {
      preHandler: [app.authenticate(["analytics:read"])],
      schema: {
        tags: ["Analytics"],
        summary: "Unified daily timeline correlating calories, protein, body weight, workout volume, and strength",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          days: z.coerce.number().int().min(7).max(3650).default(30),
          exercise_id: z.uuid().optional(),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const days = request.query.days;
      const endDate = todayIsoDate();
      const startDate = addDaysIsoDate(endDate, -(days - 1));
      const startTs = new Date(`${startDate}T00:00:00.000Z`);

      const [nutRows, metricRows, workoutRows] = await Promise.all([
        db
          .select()
          .from(nutritionLogs)
          .where(
            and(
              eq(nutritionLogs.userId, request.auth.userId),
              gte(nutritionLogs.loggedDate, startDate),
              lte(nutritionLogs.loggedDate, endDate)
            )
          ),
        db
          .select()
          .from(bodyMetrics)
          .where(
            and(
              eq(bodyMetrics.userId, request.auth.userId),
              gte(bodyMetrics.recordedDate, startDate),
              lte(bodyMetrics.recordedDate, endDate)
            )
          )
          .orderBy(asc(bodyMetrics.recordedDate)),
        db
          .select()
          .from(workouts)
          .where(
            and(
              eq(workouts.userId, request.auth.userId),
              eq(workouts.status, "completed"),
              gte(workouts.startTime, startTs)
            )
          )
          .orderBy(asc(workouts.startTime)),
      ]);

      const strengthByDate = new Map<string, number>();
      let trackedExerciseName: string | null = null;
      if (request.query.exercise_id && workoutRows.length > 0) {
        const [ex] = await db
          .select({ name: exercises.name })
          .from(exercises)
          .where(eq(exercises.id, request.query.exercise_id))
          .limit(1);
        trackedExerciseName = ex?.name ?? null;
        const wIds = workoutRows.map((w) => w.id);
        const setRows = await db
          .select({
            workoutId: workoutExercises.workoutId,
            estimated1rmKg: workoutSets.estimated1rmKg,
            isCompleted: workoutSets.isCompleted,
            setType: workoutSets.setType,
          })
          .from(workoutExercises)
          .innerJoin(workoutSets, eq(workoutSets.workoutExerciseId, workoutExercises.id))
          .where(
            and(
              inArray(workoutExercises.workoutId, wIds),
              eq(workoutExercises.exerciseId, request.query.exercise_id)
            )
          );
        const wDateMap = new Map(
          workoutRows.map((w) => [w.id, (w.endTime ?? w.startTime).toISOString().slice(0, 10)])
        );
        for (const s of setRows) {
          if (!s.isCompleted || s.setType === "warmup" || !s.estimated1rmKg) continue;
          const date = wDateMap.get(s.workoutId);
          if (!date) continue;
          const prev = strengthByDate.get(date) ?? 0;
          if (s.estimated1rmKg > prev) strengthByDate.set(date, s.estimated1rmKg);
        }
      }

      const calByDate = new Map<string, { cal: number; pro: number }>();
      for (const n of nutRows) {
        const cur = calByDate.get(n.loggedDate) ?? { cal: 0, pro: 0 };
        cur.cal += n.caloriesKcal;
        cur.pro += n.proteinG;
        calByDate.set(n.loggedDate, cur);
      }

      const weightByDate = new Map<string, number>();
      const bfByDate = new Map<string, number>();
      for (const m of metricRows) {
        if (m.weightKg !== null) weightByDate.set(m.recordedDate, m.weightKg);
        if (m.bodyFatPct !== null) bfByDate.set(m.recordedDate, m.bodyFatPct);
      }

      const volByDate = new Map<string, number>();
      for (const w of workoutRows) {
        const d = (w.endTime ?? w.startTime).toISOString().slice(0, 10);
        volByDate.set(d, (volByDate.get(d) ?? 0) + w.totalVolumeKg);
      }

      const timeline = [];
      let lastKnownWeight: number | null = null;
      for (let i = 0; i < days; i++) {
        const date = addDaysIsoDate(startDate, i);
        const exactWeight = weightByDate.get(date) ?? null;
        if (exactWeight !== null) lastKnownWeight = exactWeight;
        const nut = calByDate.get(date);
        timeline.push({
          date,
          calories_kcal: nut ? round1(nut.cal) : null,
          protein_g: nut ? round1(nut.pro) : null,
          weight_kg: exactWeight,
          weight_trend_kg: exactWeight ?? lastKnownWeight,
          body_fat_pct: bfByDate.get(date) ?? null,
          workout_volume_kg: volByDate.has(date) ? round1(volByDate.get(date)!) : null,
          tracked_1rm_kg: strengthByDate.get(date) ?? null,
        });
      }

      return {
        range_days: days,
        start_date: startDate,
        end_date: endDate,
        tracked_exercise_id: request.query.exercise_id ?? null,
        tracked_exercise_name: trackedExerciseName,
        timeline,
      };
    }
  );
};
