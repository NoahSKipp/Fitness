import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  ConvertWorkoutToRoutineSchema,
  CreateWorkoutSchema,
  FinishActiveWorkoutSchema,
  HevyImportJsonSchema,
  IsoDateSchema,
  MuscleGroupSchema,
  StartActiveWorkoutSchema,
  UpdateActiveWorkoutSchema,
  UpdateCompletedWorkoutSchema,
  WorkoutStatusSchema,
  addDaysIsoDate,
  type WorkoutExerciseInput,
} from "@anvil/shared";
import { getDb, type Database } from "../db/client.js";
import {
  exercises,
  personalRecords,
  routineExercises,
  routineSets,
  routines,
  workoutExercises,
  workoutPosts,
  workoutSets,
  workouts,
} from "../db/schema.js";
import { dayStreaks, listBreaks } from "../services/breaks.js";
import { daySpan, localToday, startOfDay, userTimeZone, userToday, workoutDay, zoneForWorkout } from "../services/local-day.js";
import {
  detectAndSavePersonalRecords,
  calcSetMetrics,
  recalculatePersonalRecordsForExercises,
} from "../services/pr-engine.js";
import {
  compareWorkoutToRoutine,
  createRoutineFromWorkout,
  syncRoutineFromWorkout,
} from "../services/routine-sync.js";
import { crosspostWorkoutToHevy } from "../services/hevy-crosspost.js";
import { exportHevyCsvForUser, importHevyCsvForUser } from "../services/hevy-csv.js";
import { HevyApiError, fetchHevyWorkouts, hevyWorkoutsToCsv } from "../services/hevy-api.js";
import {
  autoUpsertWorkoutPost,
  buildExerciseTimeline,
  computeHeartRateSummary,
} from "../services/workout-telemetry.js";
import { hydrateRoutines, ownFolderId } from "./routines.js";
import { limit } from "../services/rate-limit.js";

async function resolveWorkoutExerciseIds(
  db: Database,
  userId: string,
  items: WorkoutExerciseInput[]
): Promise<Map<number, { id: string; trackingType: string }>> {
  const available = await db
    .select({ id: exercises.id, slug: exercises.slug, trackingType: exercises.trackingType })
    .from(exercises)
    .where(or(isNull(exercises.userId), eq(exercises.userId, userId)));
  const byId = new Map(available.map((e) => [e.id, e]));
  const bySlug = new Map(available.map((e) => [e.slug, e]));
  const result = new Map<number, { id: string; trackingType: string }>();

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const hit =
      (item.exercise_id && byId.get(item.exercise_id)) ||
      (item.exercise_slug && bySlug.get(item.exercise_slug));
    if (!hit) {
      const err = new Error(
        `Exercise at index ${i} could not be resolved. Provide a valid exercise_id or exercise_slug.`
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    result.set(i, { id: hit.id, trackingType: hit.trackingType });
  }
  return result;
}

async function getPreviousSetsMap(
  db: Database,
  userId: string,
  exerciseIds: string[],
  excludeWorkoutId?: string
) {
  const uniqueIds = Array.from(new Set(exerciseIds));
  const result = new Map<
    string,
    Array<{
      set_index: number;
      set_type: string;
      weight_kg: number | null;
      reps: number | null;
      distance_km: number | null;
      duration_seconds: number | null;
      rpe: number | null;
    }>
  >();
  if (uniqueIds.length === 0) return result;

  for (const exId of uniqueIds) {
    const rows = await db
      .select({
        weId: workoutExercises.id,
        workoutId: workouts.id,
      })
      .from(workoutExercises)
      .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
      .where(
        and(
          eq(workouts.userId, userId),
          eq(workouts.status, "completed"),
          eq(workoutExercises.exerciseId, exId)
        )
      )
      .orderBy(desc(workouts.endTime), desc(workouts.startTime))
      .limit(2);

    const latest = rows.find((r) => r.workoutId !== excludeWorkoutId);
    if (!latest) continue;

    const sets = await db
      .select()
      .from(workoutSets)
      .where(eq(workoutSets.workoutExerciseId, latest.weId))
      .orderBy(asc(workoutSets.setIndex));

    result.set(
      exId,
      sets.map((s) => ({
        set_index: s.setIndex,
        set_type: s.setType,
        weight_kg: s.weightKg !== null ? Number(s.weightKg) : null,
        reps: s.reps,
        distance_km: s.distanceKm !== null ? Number(s.distanceKm) : null,
        duration_seconds: s.durationSeconds,
        rpe: s.rpe !== null ? Number(s.rpe) : null,
      }))
    );
  }
  return result;
}

export async function hydrateWorkouts(
  db: Database,
  workoutRows: (typeof workouts.$inferSelect)[],
  options?: { includePreviousSets?: boolean }
) {
  if (workoutRows.length === 0) return [];
  const workoutIds = workoutRows.map((w) => w.id);

  const weRows = await db
    .select({ we: workoutExercises, ex: exercises })
    .from(workoutExercises)
    .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
    .where(inArray(workoutExercises.workoutId, workoutIds))
    .orderBy(asc(workoutExercises.orderIndex));

  const weIds = weRows.map((x) => x.we.id);
  const wsRows =
    weIds.length > 0
      ? await db
          .select()
          .from(workoutSets)
          .where(inArray(workoutSets.workoutExerciseId, weIds))
          .orderBy(asc(workoutSets.setIndex))
      : [];

  const prRows = await db
    .select({ pr: personalRecords, exerciseName: exercises.name })
    .from(personalRecords)
    .innerJoin(exercises, eq(personalRecords.exerciseId, exercises.id))
    .where(inArray(personalRecords.workoutId, workoutIds));

  let prevMap = new Map<
    string,
    Array<{
      set_index: number;
      set_type: string;
      weight_kg: number | null;
      reps: number | null;
      distance_km: number | null;
      duration_seconds: number | null;
      rpe: number | null;
    }>
  >();
  if (options?.includePreviousSets && workoutRows.length === 1) {
    prevMap = await getPreviousSetsMap(
      db,
      workoutRows[0].userId,
      weRows.map((x) => x.we.exerciseId),
      workoutRows[0].id
    );
  }

  const routineIds = Array.from(
    new Set(workoutRows.map((w) => w.routineId).filter((id): id is string => Boolean(id)))
  );
  const routineNameMap = new Map<string, string>();
  if (routineIds.length > 0) {
    const rRows = await db
      .select({ id: routines.id, name: routines.name })
      .from(routines)
      .where(inArray(routines.id, routineIds));
    for (const r of rRows) routineNameMap.set(r.id, r.name);
  }

  return workoutRows.map((w) => {
    const exList = weRows
      .filter((x) => x.we.workoutId === w.id)
      .map((x) => ({
        id: x.we.id,
        exercise_id: x.we.exerciseId,
        exercise_slug: x.ex.slug,
        exercise_name: x.ex.name,
        primary_muscle: x.ex.primaryMuscle,
        secondary_muscles: x.ex.secondaryMuscles,
        equipment: x.ex.equipment,
        tracking_type: x.ex.trackingType,
        image_urls: x.ex.imageUrls ?? [],
        order_index: x.we.orderIndex,
        superset_id: x.we.supersetId,
        rest_seconds: x.we.restSeconds,
        notes: x.we.notes,
        previous_sets: prevMap.get(x.we.exerciseId) ?? [],
        sets: wsRows
          .filter((s) => s.workoutExerciseId === x.we.id)
          .map((s) => ({
            id: s.id,
            set_index: s.setIndex,
            set_type: s.setType,
            weight_kg: s.weightKg !== null ? Number(s.weightKg) : null,
            reps: s.reps,
            distance_km: s.distanceKm !== null ? Number(s.distanceKm) : null,
            duration_seconds: s.durationSeconds,
            rpe: s.rpe !== null ? Number(s.rpe) : null,
            is_completed: s.isCompleted,
            completed_at: s.completedAt?.toISOString() ?? null,
            estimated_1rm_kg: s.estimated1rmKg,
            set_volume_kg: s.setVolumeKg,
          })),
      }));

    const prs = prRows
      .filter((p) => p.pr.workoutId === w.id)
      .map((p) => ({
        id: p.pr.id,
        exercise_id: p.pr.exerciseId,
        exercise_name: p.exerciseName,
        workout_id: p.pr.workoutId,
        workout_set_id: p.pr.workoutSetId,
        record_type: p.pr.recordType,
        value: p.pr.value,
        previous_value: p.pr.previousValue,
        achieved_at: p.pr.achievedAt.toISOString(),
      }));

    return {
      id: w.id,
      routine_id: w.routineId,
      routine_name: w.routineId ? routineNameMap.get(w.routineId) ?? null : null,
      title: w.title,
      description: w.description,
      status: w.status,
      start_time: w.startTime.toISOString(),
      end_time: w.endTime?.toISOString() ?? null,
      time_zone: w.timeZone ?? null,
      duration_seconds: w.durationSeconds,
      total_volume_kg: w.totalVolumeKg,
      total_sets: w.totalSets,
      avg_heart_rate_bpm: w.avgHeartRateBpm ?? null,
      max_heart_rate_bpm: w.maxHeartRateBpm ?? null,
      min_heart_rate_bpm: w.minHeartRateBpm ?? null,
      active_calories_kcal: w.activeCaloriesKcal ?? null,
      wear_device_name: w.wearDeviceName ?? null,
      gym: w.gymName ?? null,
      hevy_sync_status: w.hevySyncStatus ?? null,
      hevy_sync_error: w.hevySyncError ?? null,
      hevy_workout_id: w.hevyWorkoutId ?? null,
      heart_rate_samples: w.heartRateSamples ?? null,
      exercise_timeline: buildExerciseTimeline(w.startTime, w.durationSeconds, exList),
      personal_records: prs,
      exercises: exList,
    };
  });
}

async function replaceWorkoutExercises(
  tx: Database,
  workoutId: string,
  items: WorkoutExerciseInput[],
  exMap: Map<number, { id: string; trackingType: string }>,
  defaultCompletedAt: Date | null
): Promise<{ totalVolumeKg: number; totalSets: number }> {
  await tx.delete(workoutExercises).where(eq(workoutExercises.workoutId, workoutId));

  let totalVolumeKg = 0;
  let totalSets = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const resolved = exMap.get(i)!;
    const [we] = await tx
      .insert(workoutExercises)
      .values({
        workoutId,
        exerciseId: resolved.id,
        orderIndex: item.order_index ?? i,
        supersetId: item.superset_id ?? null,
        restSeconds: item.rest_seconds ?? null,
        notes: item.notes ?? null,
      })
      .returning();

    if (item.sets.length > 0) {
      const setValues = item.sets.map((s, j) => {
        const setType = s.set_type ?? "normal";
        const isCompleted = s.is_completed ?? false;
        const isStrengthSet =
          s.reps !== null && s.reps !== undefined
            ? true
            : s.weight_kg !== null && s.weight_kg !== undefined && s.weight_kg > 0;
        const durationSeconds =
          s.duration_seconds === 0 && isStrengthSet ? null : (s.duration_seconds ?? null);

        const { setVolumeKg, estimated1rmKg } = calcSetMetrics(
          s.weight_kg,
          s.reps,
          setType,
          isCompleted,
          resolved.trackingType
        );
        if (isCompleted) {
          totalSets++;
          if (setType !== "warmup" && setVolumeKg) totalVolumeKg += setVolumeKg;
        }
        return {
          workoutExerciseId: we.id,
          setIndex: s.set_index ?? j,
          setType,
          weightKg: s.weight_kg ?? null,
          reps: s.reps ?? null,
          distanceKm: s.distance_km ?? null,
          durationSeconds,
          rpe: s.rpe ?? null,
          isCompleted,
          completedAt: isCompleted
            ? s.completed_at
              ? new Date(s.completed_at)
              : defaultCompletedAt ?? new Date()
            : null,
          estimated1rmKg,
          setVolumeKg,
        };
      });
      await tx.insert(workoutSets).values(setValues);
    }
  }

  return {
    totalVolumeKg: Math.round(totalVolumeKg * 100) / 100,
    totalSets,
  };
}

export const workoutsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  // Hevy CSV Import & Export (registered before /:id)
  app.post(
    "/import/hevy",
    {
      bodyLimit: 12 * 1024 * 1024,
      preHandler: [app.authenticate(["workouts:write"]), limit("import", 30, 60)],
      schema: {
        tags: ["Workouts", "Import/Export"],
        summary: "Import workouts from a Hevy 14-column CSV export (multi-locale, idempotent)",
        description:
          "Accepts multipart/form-data CSV file upload, JSON ({ csv: string }), or raw text/csv body. Supports English, German, Spanish, French, Italian, Portuguese, and ISO-8601 timestamps, overnight sessions, auto-creating missing custom exercises with multi-language equipment/tracking inference, and PR recalculation. Pass ?dry_run=true to preview without writing.",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          dry_run: z
            .union([z.boolean(), z.enum(["true", "false"])])
            .optional()
            .transform((v) => v === true || v === "true"),
        }),
      },
    },
    async (request, reply) => {
      let csvText = "";

      if (request.isMultipart()) {
        const file = await request.file();
        if (!file) {
          return reply.code(400).send({
            error: "missing_file",
            message: "Upload a Hevy CSV file in a multipart form field.",
          });
        }
        const buf = await file.toBuffer();
        csvText = buf.toString("utf8");
      } else if (typeof request.body === "string") {
        csvText = request.body;
      } else {
        const parsed = HevyImportJsonSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return reply.code(400).send({
            error: "validation_error",
            message: "Provide a CSV file upload, raw text/csv body, or JSON { csv: string }.",
          });
        }
        csvText = parsed.data.csv;
      }

      if (!csvText.trim()) {
        return reply.code(400).send({
          error: "empty_csv",
          message: "CSV content is empty.",
        });
      }

      try {
        const summary = await importHevyCsvForUser(getDb(), request.auth.userId, csvText, {
          dryRun: request.query.dry_run,
        });
        return reply.code(request.query.dry_run ? 200 : 201).send(summary);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to parse Hevy CSV.";
        return reply.code(400).send({ error: "csv_parse_error", message: msg });
      }
    }
  );

  app.post(
    "/import/hevy-api",
    {
      preHandler: [app.authenticate(["workouts:write"]), limit("import", 30, 60)],
      schema: {
        tags: ["Workouts", "Import/Export"],
        summary: "Import the full workout history from the Hevy API (needs the user's Hevy PRO API key; never stored)",
        security: [{ bearerAuth: [] }],
        body: z.object({ api_key: z.string().min(8).max(128) }),
        querystring: z.object({
          dry_run: z
            .union([z.boolean(), z.enum(["true", "false"])])
            .optional()
            .transform((v) => v === true || v === "true"),
        }),
      },
    },
    async (request, reply) => {
      try {
        const list = await fetchHevyWorkouts(request.body.api_key.trim());
        if (list.length === 0) {
          return reply.code(400).send({ error: "empty_history", message: "Hevy returned no workouts for this key." });
        }
        const summary = await importHevyCsvForUser(
          getDb(),
          request.auth.userId,
          hevyWorkoutsToCsv(list),
          { dryRun: request.query.dry_run }
        );
        return reply.code(request.query.dry_run ? 200 : 201).send(summary);
      } catch (err) {
        const status = err instanceof HevyApiError ? err.statusCode : 400;
        return reply.code(status).send({
          error: "hevy_api_import_failed",
          message: err instanceof Error ? err.message : "Hevy import failed.",
        });
      }
    }
  );

  app.get(
    "/export/hevy",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Workouts", "Import/Export"],
        summary: "Export all completed workouts in exact 14-column Hevy CSV format",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const csv = await exportHevyCsvForUser(getDb(), request.auth.userId);
      reply.header("Content-Type", "text/csv; charset=utf-8");
      reply.header("Content-Disposition", 'attachment; filename="anvil-hevy-export.csv"');
      return reply.send(csv);
    }
  );

  // Which muscles were trained on each of the last N days (body graphic)
  app.get(
    "/analytics/muscle-days",
    {
      preHandler: [app.authenticate(["analytics:read"])],
      schema: {
        tags: ["Workouts", "Analytics"],
        summary: "Working sets per primary/secondary muscle for each of the last N days",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          days: z.coerce.number().int().min(1).max(3650).default(7),
          end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
          /** Adds what every exercise contributed, for the figures of a single muscle */
          details: z.literal("1").optional(),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const endDate = request.query.end ?? (await userToday(request.auth.userId));
      const startDate = addDaysIsoDate(endDate, -(request.query.days - 1));
      const span = daySpan(startDate, endDate);

      const rows = await db
        .select({
          workoutId: workouts.id,
          exerciseId: exercises.id,
          exerciseName: exercises.name,
          volumeKg: workoutSets.setVolumeKg,
          startTime: workouts.startTime,
          endTime: workouts.endTime,
          timeZone: workouts.timeZone,
          primaryMuscle: exercises.primaryMuscle,
          secondaryMuscles: exercises.secondaryMuscles,
          setType: workoutSets.setType,
        })
        .from(workouts)
        .innerJoin(workoutExercises, eq(workoutExercises.workoutId, workouts.id))
        .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
        .innerJoin(workoutSets, eq(workoutSets.workoutExerciseId, workoutExercises.id))
        .where(
          and(
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "completed"),
            eq(workoutSets.isCompleted, true),
            gte(workouts.startTime, span.gte),
            lt(workouts.startTime, span.lt)
          )
        );

      const byDay = new Map<string, Record<string, number>>();
      for (let i = 0; i < request.query.days; i++) byDay.set(addDaysIsoDate(startDate, i), {});
      for (const r of rows) {
        if (r.setType === "warmup") continue;
        const day = workoutDay(r);
        const bucket = byDay.get(day);
        if (!bucket) continue;
        bucket[r.primaryMuscle] = (bucket[r.primaryMuscle] ?? 0) + 1;
        for (const sec of r.secondaryMuscles) bucket[sec] = (bucket[sec] ?? 0) + 0.5;
      }
      const dayList = Array.from(byDay.entries()).map(([date, muscles]) => ({ date, muscles }));
      if (!request.query.details) return { days: dayList };

      const records = await db
        .select({ workoutId: personalRecords.workoutId, exerciseId: personalRecords.exerciseId, n: sql<number>`count(*)::int` })
        .from(personalRecords)
        .innerJoin(workouts, eq(personalRecords.workoutId, workouts.id))
        .where(
          and(
            eq(personalRecords.userId, request.auth.userId),
            gte(workouts.startTime, span.gte),
            lt(workouts.startTime, span.lt)
          )
        )
        .groupBy(personalRecords.workoutId, personalRecords.exerciseId);
      const recordCounts = new Map(records.map((p) => [`${p.workoutId}:${p.exerciseId}`, p.n]));

      const exerciseInfo: Record<string, { name: string; primary: string; secondary: string[] }> = {};
      const entries = new Map<
        string,
        { date: string; workout_id: string; exercise_id: string; sets: number; volume_kg: number; records: number }
      >();
      for (const r of rows) {
        const date = workoutDay(r);
        if (r.setType === "warmup" || !byDay.has(date)) continue;
        exerciseInfo[r.exerciseId] = { name: r.exerciseName, primary: r.primaryMuscle, secondary: r.secondaryMuscles };
        const key = `${r.workoutId}:${r.exerciseId}`;
        const entry = entries.get(key) ?? {
          date,
          workout_id: r.workoutId,
          exercise_id: r.exerciseId,
          sets: 0,
          volume_kg: 0,
          records: recordCounts.get(key) ?? 0,
        };
        entry.sets += 1;
        entry.volume_kg += r.volumeKg ?? 0;
        entries.set(key, entry);
      }
      return {
        days: dayList,
        exercises: exerciseInfo,
        entries: [...entries.values()].map((e) => ({ ...e, volume_kg: Math.round(e.volume_kg * 100) / 100 })),
      };
    }
  );

  // Analytics summary
  app.get(
    "/analytics/summary",
    {
      preHandler: [app.authenticate(["analytics:read"])],
      schema: {
        tags: ["Workouts", "Analytics"],
        summary: "Workout analytics summary (weekly muscle sets, volume, frequency, streaks, PRs)",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          days: z.coerce.number().int().min(7).max(3650).default(30),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const days = request.query.days;
      const zone = await userTimeZone(request.auth.userId);
      const endDate = localToday(zone);
      const startDate = addDaysIsoDate(endDate, -(days - 1));
      const startTs = startOfDay(startDate, zone);

      const recentWorkouts = await db
        .select()
        .from(workouts)
        .where(
          and(
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "completed"),
            gte(workouts.startTime, daySpan(startDate, endDate).gte)
          )
        )
        .orderBy(asc(workouts.startTime));
      const completedWorkouts = recentWorkouts.filter((w) => workoutDay(w) >= startDate);

      const allCompletedDatesRows = await db
        .select({ startTime: workouts.startTime, endTime: workouts.endTime, timeZone: workouts.timeZone })
        .from(workouts)
        .where(and(eq(workouts.userId, request.auth.userId), eq(workouts.status, "completed")))
        .orderBy(desc(workouts.startTime));

      const activeDateSet = new Set<string>();
      for (const row of allCompletedDatesRows) {
        activeDateSet.add(workoutDay(row));
      }

      const streaks = dayStreaks(activeDateSet, endDate, await listBreaks(request.auth.userId));

      const workoutIds = completedWorkouts.map((w) => w.id);
      const muscleSetsMap = new Map<string, number>();
      const muscleVolumeMap = new Map<string, number>();
      const exerciseTopMap = new Map<string, { name: string; count: number; best1rm: number }>();

      if (workoutIds.length > 0) {
        const rows = await db
          .select({
            primaryMuscle: exercises.primaryMuscle,
            secondaryMuscles: exercises.secondaryMuscles,
            exerciseId: exercises.id,
            exerciseName: exercises.name,
            setType: workoutSets.setType,
            isCompleted: workoutSets.isCompleted,
            setVolumeKg: workoutSets.setVolumeKg,
            estimated1rmKg: workoutSets.estimated1rmKg,
          })
          .from(workoutExercises)
          .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
          .innerJoin(workoutSets, eq(workoutSets.workoutExerciseId, workoutExercises.id))
          .where(inArray(workoutExercises.workoutId, workoutIds));

        for (const r of rows) {
          if (!r.isCompleted || r.setType === "warmup") continue;
          const vol = r.setVolumeKg ?? 0;
          muscleSetsMap.set(r.primaryMuscle, (muscleSetsMap.get(r.primaryMuscle) ?? 0) + 1);
          muscleVolumeMap.set(r.primaryMuscle, (muscleVolumeMap.get(r.primaryMuscle) ?? 0) + vol);
          for (const sec of r.secondaryMuscles) {
            muscleSetsMap.set(sec, (muscleSetsMap.get(sec) ?? 0) + 0.5);
          }

          const exStat = exerciseTopMap.get(r.exerciseId) ?? {
            name: r.exerciseName,
            count: 0,
            best1rm: 0,
          };
          exStat.count++;
          if ((r.estimated1rmKg ?? 0) > exStat.best1rm) {
            exStat.best1rm = r.estimated1rmKg ?? 0;
          }
          exerciseTopMap.set(r.exerciseId, exStat);
        }
      }

      const weeks = Math.max(1, days / 7);
      const muscleDistribution = Array.from(muscleSetsMap.entries())
        .map(([muscle, sets]) => ({
          muscle_group: muscle,
          total_sets: Math.round(sets * 10) / 10,
          weekly_sets: Math.round((sets / weeks) * 10) / 10,
          total_volume_kg: Math.round((muscleVolumeMap.get(muscle) ?? 0) * 100) / 100,
        }))
        .sort((a, b) => b.total_sets - a.total_sets);

      const recentPrRows = await db
        .select({ pr: personalRecords, exerciseName: exercises.name })
        .from(personalRecords)
        .innerJoin(exercises, eq(personalRecords.exerciseId, exercises.id))
        .where(
          and(
            eq(personalRecords.userId, request.auth.userId),
            gte(personalRecords.achievedAt, startTs)
          )
        )
        .orderBy(desc(personalRecords.achievedAt))
        .limit(25);
      const [{ count: prCount }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(personalRecords)
        .where(
          and(
            eq(personalRecords.userId, request.auth.userId),
            gte(personalRecords.achievedAt, startTs)
          )
        );

      const totalVolumeKg =
        Math.round(completedWorkouts.reduce((s, w) => s + w.totalVolumeKg, 0) * 100) / 100;
      const totalSets = completedWorkouts.reduce((s, w) => s + w.totalSets, 0);
      const totalDurationSeconds = completedWorkouts.reduce((s, w) => s + w.durationSeconds, 0);

      const calendarActivity = [];
      for (let i = 0; i < days; i++) {
        const date = addDaysIsoDate(startDate, i);
        const dayWorkouts = completedWorkouts.filter(
          (w) => workoutDay(w) === date
        );
        calendarActivity.push({
          date,
          workout_count: dayWorkouts.length,
          volume_kg:
            Math.round(dayWorkouts.reduce((s, w) => s + w.totalVolumeKg, 0) * 100) / 100,
        });
      }

      const performedExercises = Array.from(exerciseTopMap.entries())
        .map(([exercise_id, stat]) => ({
          exercise_id,
          exercise_name: stat.name,
          sets_logged: stat.count,
          best_1rm_kg: Math.round(stat.best1rm * 100) / 100,
        }))
        .sort((a, b) => b.sets_logged - a.sets_logged);

      return {
        range_days: days,
        first_workout_date: [...activeDateSet].sort()[0] ?? null,
        start_date: startDate,
        end_date: endDate,
        total_workouts: completedWorkouts.length,
        workouts_per_week: Math.round((completedWorkouts.length / weeks) * 10) / 10,
        total_volume_kg: totalVolumeKg,
        total_sets: totalSets,
        total_duration_seconds: totalDurationSeconds,
        avg_duration_seconds:
          completedWorkouts.length > 0
            ? Math.round(totalDurationSeconds / completedWorkouts.length)
            : 0,
        current_streak_days: streaks.current,
        longest_streak_days: streaks.longest,
        muscle_distribution: muscleDistribution,
        volume_series: completedWorkouts.map((w) => ({
          workout_id: w.id,
          title: w.title,
          date: workoutDay(w),
          volume_kg: w.totalVolumeKg,
          duration_seconds: w.durationSeconds,
          total_sets: w.totalSets,
        })),
        calendar_activity: calendarActivity,
        performed_exercises: performedExercises,
        pr_count: prCount,
        recent_prs: recentPrRows.map((p) => ({
          id: p.pr.id,
          exercise_id: p.pr.exerciseId,
          exercise_name: p.exerciseName,
          workout_id: p.pr.workoutId,
          record_type: p.pr.recordType,
          value: p.pr.value,
          previous_value: p.pr.previousValue,
          achieved_at: p.pr.achievedAt.toISOString(),
        })),
      };
    }
  );

  // Active workout draft management
  app.get(
    "/active",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Workouts"],
        summary: "Get the current in-progress workout draft (with ghost previous sets)",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const db = getDb();
      const [active] = await db
        .select()
        .from(workouts)
        .where(and(eq(workouts.userId, request.auth.userId), eq(workouts.status, "in_progress")))
        .orderBy(desc(workouts.updatedAt))
        .limit(1);
      if (!active) return { workout: null };
      const [hydrated] = await hydrateWorkouts(db, [active], { includePreviousSets: true });
      return { workout: hydrated };
    }
  );

  app.post(
    "/active",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Workouts"],
        summary: "Start an active workout (blank or initialized from a routine with ghost values)",
        security: [{ bearerAuth: [] }],
        body: StartActiveWorkoutSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(workouts)
        .where(and(eq(workouts.userId, request.auth.userId), eq(workouts.status, "in_progress")))
        .orderBy(desc(workouts.updatedAt))
        .limit(1);
      if (existing) {
        const [hydrated] = await hydrateWorkouts(db, [existing], { includePreviousSets: true });
        return reply.send({ workout: hydrated, resumed: true });
      }

      const b = request.body;
      const zone = await zoneForWorkout(request.auth.userId);
      const created = await db.transaction(async (tx) => {
        let title = b.title?.trim() || "New Workout";
        let routineId: string | null = null;

        if (b.routine_id) {
          const [r] = await tx
            .select()
            .from(routines)
            .where(and(eq(routines.id, b.routine_id), eq(routines.userId, request.auth.userId)))
            .limit(1);
          if (!r) {
            const err = new Error("Routine not found.") as Error & { statusCode?: number };
            err.statusCode = 404;
            throw err;
          }
          routineId = r.id;
          if (!b.title) title = r.name;
        }

        const [workout] = await tx
          .insert(workouts)
          .values({
            userId: request.auth.userId,
            routineId,
            title,
            status: "in_progress",
            startTime: new Date(),
            timeZone: zone,
          })
          .returning();

        if (routineId) {
          const rExercises = await tx
            .select()
            .from(routineExercises)
            .where(eq(routineExercises.routineId, routineId))
            .orderBy(asc(routineExercises.orderIndex));

          const rSets = rExercises.length
            ? await tx
                .select()
                .from(routineSets)
                .where(inArray(routineSets.routineExerciseId, rExercises.map((e) => e.id)))
                .orderBy(asc(routineSets.setIndex))
            : [];

          for (let i = 0; i < rExercises.length; i++) {
            const re = rExercises[i];
            const [we] = await tx
              .insert(workoutExercises)
              .values({
                workoutId: workout.id,
                exerciseId: re.exerciseId,
                orderIndex: i,
                supersetId: re.supersetId,
                restSeconds: re.restSeconds,
                // Routine notes are private cues. Workout notes are shown on the post, so never copy them.
                notes: null,
              })
              .returning();

            const sets = rSets.filter((s) => s.routineExerciseId === re.id);
            if (sets.length > 0) {
              await tx.insert(workoutSets).values(
                sets.map((s) => ({
                  workoutExerciseId: we.id,
                  setIndex: s.setIndex,
                  setType: s.setType,
                  weightKg: s.targetWeightKg,
                  reps: s.targetReps ?? s.targetRepsMin ?? null,
                  distanceKm: s.targetDistanceKm,
                  durationSeconds: s.targetDurationSeconds,
                  rpe: s.targetRpe,
                  isCompleted: false,
                }))
              );
            }
          }
        }

        return workout;
      });

      const [hydrated] = await hydrateWorkouts(db, [created], { includePreviousSets: true });
      return reply.code(201).send({ workout: hydrated, resumed: false });
    }
  );

  app.put(
    "/active/:id",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Workouts"],
        summary: "Save/sync active workout draft state",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateActiveWorkoutSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(workouts)
        .where(
          and(
            eq(workouts.id, request.params.id),
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "in_progress")
          )
        )
        .limit(1);
      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Active workout not found." });
      }

      const b = request.body;
      const exMap = b.exercises
        ? await resolveWorkoutExerciseIds(db, request.auth.userId, b.exercises)
        : null;

      const updated = await db.transaction(async (tx) => {
        const updates: Partial<typeof workouts.$inferInsert> = { updatedAt: new Date() };
        if (b.title !== undefined) updates.title = b.title.trim();
        if (b.description !== undefined) updates.description = b.description;
        if (b.start_time !== undefined) updates.startTime = new Date(b.start_time);

        if (b.exercises && exMap) {
          const totals = await replaceWorkoutExercises(
            tx as unknown as Database,
            existing.id,
            b.exercises,
            exMap,
            null
          );
          updates.totalVolumeKg = totals.totalVolumeKg;
          updates.totalSets = totals.totalSets;
        }

        const [row] = await tx
          .update(workouts)
          .set(updates)
          .where(eq(workouts.id, existing.id))
          .returning();
        return row;
      });

      const [hydrated] = await hydrateWorkouts(db, [updated], { includePreviousSets: true });
      return reply.send({ workout: hydrated });
    }
  );

  app.post(
    "/active/:id/finish",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Workouts"],
        summary: "Finish active workout, detect PRs, and optionally sync changes back to routine",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: FinishActiveWorkoutSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(workouts)
        .where(
          and(
            eq(workouts.id, request.params.id),
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "in_progress")
          )
        )
        .limit(1);
      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Active workout not found." });
      }

      const b = request.body;
      const endTime = b.end_time ? new Date(b.end_time) : new Date();
      const durationSeconds =
        b.duration_seconds ??
        Math.max(0, Math.round((endTime.getTime() - existing.startTime.getTime()) / 1000));

      const exMap = b.exercises
        ? await resolveWorkoutExerciseIds(db, request.auth.userId, b.exercises)
        : null;

      const hrSummary = computeHeartRateSummary(b.heart_rate_samples, {
        avg: b.avg_heart_rate_bpm,
        max: b.max_heart_rate_bpm,
        min: b.min_heart_rate_bpm,
      });

      await db.transaction(async (tx) => {
        let totalVolumeKg = existing.totalVolumeKg;
        let totalSets = existing.totalSets;

        if (b.exercises && exMap) {
          const totals = await replaceWorkoutExercises(
            tx as unknown as Database,
            existing.id,
            b.exercises,
            exMap,
            endTime
          );
          totalVolumeKg = totals.totalVolumeKg;
          totalSets = totals.totalSets;
        } else {
          const weRows = await tx
            .select({ id: workoutExercises.id, trackingType: exercises.trackingType })
            .from(workoutExercises)
            .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
            .where(eq(workoutExercises.workoutId, existing.id));
          if (weRows.length > 0) {
            const trackMap = new Map(weRows.map((r) => [r.id, r.trackingType]));
            const wsRows = await tx
              .select()
              .from(workoutSets)
              .where(inArray(workoutSets.workoutExerciseId, weRows.map((r) => r.id)));
            totalVolumeKg = 0;
            totalSets = 0;
            for (const s of wsRows) {
              if (!s.isCompleted) continue;
              totalSets++;
              const wNum = s.weightKg !== null ? Number(s.weightKg) : null;
              const { setVolumeKg, estimated1rmKg } = calcSetMetrics(
                wNum,
                s.reps,
                s.setType,
                true,
                trackMap.get(s.workoutExerciseId) ?? "weight_reps"
              );
              if (s.setType !== "warmup" && setVolumeKg) totalVolumeKg += setVolumeKg;
              await tx
                .update(workoutSets)
                .set({
                  setVolumeKg,
                  estimated1rmKg,
                  completedAt: s.completedAt ?? endTime,
                })
                .where(eq(workoutSets.id, s.id));
            }
            totalVolumeKg = Math.round(totalVolumeKg * 100) / 100;
          }
        }

        const updates: Partial<typeof workouts.$inferInsert> = {
          title: b.title?.trim() || existing.title,
          description: b.description !== undefined ? b.description : existing.description,
          status: "completed",
          endTime,
          durationSeconds,
          totalVolumeKg,
          totalSets,
          updatedAt: new Date(),
        };
        if (hrSummary.avgHeartRateBpm !== null) updates.avgHeartRateBpm = hrSummary.avgHeartRateBpm;
        if (hrSummary.maxHeartRateBpm !== null) updates.maxHeartRateBpm = hrSummary.maxHeartRateBpm;
        if (hrSummary.minHeartRateBpm !== null) updates.minHeartRateBpm = hrSummary.minHeartRateBpm;
        if (hrSummary.heartRateSamples !== null) updates.heartRateSamples = hrSummary.heartRateSamples;
        if (b.active_calories_kcal !== undefined) updates.activeCaloriesKcal = b.active_calories_kcal;
        if (b.wear_device_name !== undefined) updates.wearDeviceName = b.wear_device_name;
        if (b.gym !== undefined) updates.gymName = b.gym ? b.gym : null;

        await tx.update(workouts).set(updates).where(eq(workouts.id, existing.id));
      });

      const newPrs = await detectAndSavePersonalRecords(
        db,
        request.auth.userId,
        existing.id,
        endTime
      );

      let routineDiffDetected = false;
      let routineDiffSummary: string[] = [];
      let routineUpdated = false;

      if (existing.routineId) {
        const diff = await compareWorkoutToRoutine(db, existing.id, existing.routineId);
        routineDiffDetected = diff.routineDiffDetected;
        routineDiffSummary = diff.summary;
        if (b.update_routine && diff.routineDiffDetected) {
          routineUpdated = await syncRoutineFromWorkout(
            db,
            existing.id,
            existing.routineId,
            request.auth.userId
          );
        }
      }

      const [finalRow] = await db
        .select()
        .from(workouts)
        .where(eq(workouts.id, existing.id))
        .limit(1);

      const post = await autoUpsertWorkoutPost(
        db,
        request.auth.userId,
        { id: finalRow.id, title: finalRow.title, description: finalRow.description },
        { visibility: b.visibility, isPrivate: b.is_private, photoUrl: b.photo_url }
      );

      const hevy = await crosspostWorkoutToHevy(db, request.auth.userId, existing.id);
      const [hydrated] = await hydrateWorkouts(db, [
        (await db.select().from(workouts).where(eq(workouts.id, existing.id)).limit(1))[0] ?? finalRow,
      ]);

      return reply.send({
        workout: hydrated,
        hevy,
        new_prs: newPrs,
        routine_diff_detected: routineDiffDetected,
        routine_diff_summary: routineDiffSummary,
        routine_updated: routineUpdated,
        post_id: post.id,
        post_visibility: post.visibility,
      });
    }
  );

  app.delete(
    "/active/:id",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Workouts"],
        summary: "Discard an in-progress active workout",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(workouts)
        .where(
          and(
            eq(workouts.id, request.params.id),
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "in_progress")
          )
        )
        .returning({ id: workouts.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Active workout not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );

  // Full workout history listing
  app.get(
    "/",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Workouts"],
        summary: "List workout history with sets, RPE, volume, distance_km, and PRs",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          from: IsoDateSchema.optional(),
          to: IsoDateSchema.optional(),
          exercise_id: z.uuid().optional(),
          muscle_group: MuscleGroupSchema.optional(),
          status: WorkoutStatusSchema.default("completed"),
          limit: z.coerce.number().int().min(1).max(200).default(30),
          offset: z.coerce.number().int().min(0).default(0),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const { from, to, exercise_id, muscle_group, status, limit, offset } = request.query;
      const conds = [eq(workouts.userId, request.auth.userId), eq(workouts.status, status)];
      if (from) conds.push(gte(workouts.startTime, new Date(`${from}T00:00:00.000Z`)));
      if (to) conds.push(lte(workouts.startTime, new Date(`${to}T23:59:59.999Z`)));

      if (exercise_id || muscle_group) {
        const subConds = [];
        if (exercise_id) subConds.push(eq(workoutExercises.exerciseId, exercise_id));
        if (muscle_group) subConds.push(eq(exercises.primaryMuscle, muscle_group));
        const matchRows = await db
          .select({ workoutId: workoutExercises.workoutId })
          .from(workoutExercises)
          .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
          .where(and(...subConds));
        const matchIds = Array.from(new Set(matchRows.map((r) => r.workoutId)));
        if (matchIds.length === 0) return { workouts: [], count: 0 };
        conds.push(inArray(workouts.id, matchIds));
      }

      const rows = await db
        .select()
        .from(workouts)
        .where(and(...conds))
        .orderBy(desc(workouts.startTime))
        .limit(limit)
        .offset(offset);

      const hydrated = await hydrateWorkouts(db, rows);
      return { workouts: hydrated, count: hydrated.length };
    }
  );

  // Programmatic completed workout logging
  app.post(
    "/",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Workouts"],
        summary: "Log a completed workout programmatically with Auto-PR detection",
        security: [{ bearerAuth: [] }],
        body: CreateWorkoutSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      if (b.routine_id) {
        const [mine] = await db
          .select({ id: routines.id })
          .from(routines)
          .where(and(eq(routines.id, b.routine_id), eq(routines.userId, request.auth.userId)))
          .limit(1);
        if (!mine) return reply.code(404).send({ error: "not_found", message: "Routine not found." });
      }
      const exMap = await resolveWorkoutExerciseIds(db, request.auth.userId, b.exercises);

      const startTime = b.start_time ? new Date(b.start_time) : new Date();
      const endTime = b.end_time ? new Date(b.end_time) : startTime;
      const durationSeconds =
        b.duration_seconds ??
        Math.max(0, Math.round((endTime.getTime() - startTime.getTime()) / 1000));

      const hrSummary = computeHeartRateSummary(b.heart_rate_samples, {
        avg: b.avg_heart_rate_bpm,
        max: b.max_heart_rate_bpm,
        min: b.min_heart_rate_bpm,
      });

      const zone = await zoneForWorkout(request.auth.userId);
      const created = await db.transaction(async (tx) => {
        const [workout] = await tx
          .insert(workouts)
          .values({
            userId: request.auth.userId,
            routineId: b.routine_id ?? null,
            title: b.title.trim(),
            description: b.description ?? null,
            status: "completed",
            startTime,
            endTime,
            timeZone: zone,
            durationSeconds,
            avgHeartRateBpm: hrSummary.avgHeartRateBpm,
            maxHeartRateBpm: hrSummary.maxHeartRateBpm,
            minHeartRateBpm: hrSummary.minHeartRateBpm,
            activeCaloriesKcal: b.active_calories_kcal ?? null,
            wearDeviceName: b.wear_device_name ?? null,
            heartRateSamples: hrSummary.heartRateSamples,
          })
          .returning();

        const totals = await replaceWorkoutExercises(
          tx as unknown as Database,
          workout.id,
          b.exercises,
          exMap,
          endTime
        );

        const [updated] = await tx
          .update(workouts)
          .set({
            totalVolumeKg: totals.totalVolumeKg,
            totalSets: totals.totalSets,
          })
          .where(eq(workouts.id, workout.id))
          .returning();

        return updated;
      });

      const newPrs = await detectAndSavePersonalRecords(
        db,
        request.auth.userId,
        created.id,
        endTime
      );

      const post = await autoUpsertWorkoutPost(
        db,
        request.auth.userId,
        { id: created.id, title: created.title, description: created.description },
        { visibility: b.visibility, isPrivate: b.is_private }
      );

      const [hydrated] = await hydrateWorkouts(db, [created]);

      return reply.code(201).send({
        workout: hydrated,
        new_prs: newPrs,
        post_id: post.id,
        post_visibility: post.visibility,
      });
    }
  );

  // Convert completed workout into a saved Routine in 1 click
  app.post(
    "/:id/to-routine",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Workouts", "Routines"],
        summary: "Generate a saved Routine from a workout in history",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: ConvertWorkoutToRoutineSchema.optional(),
      },
    },
    async (request, reply) => {
      const db = getDb();
      if (request.body?.folder_id) await ownFolderId(db, request.auth.userId, request.body.folder_id);
      const created = await createRoutineFromWorkout(
        db,
        request.auth.userId,
        request.params.id,
        {
          name: request.body?.name,
          folderId: request.body?.folder_id,
          folderName: request.body?.folder_name,
        }
      );
      if (!created) {
        return reply.code(404).send({ error: "not_found", message: "Workout not found." });
      }
      const [hydrated] = await hydrateRoutines(db, [created]);
      return reply.code(201).send({ routine: hydrated });
    }
  );

  app.get(
    "/:id",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Workouts"],
        summary: "Get a single workout by ID with full sets and PRs",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [row] = await db
        .select()
        .from(workouts)
        .where(and(eq(workouts.id, request.params.id), eq(workouts.userId, request.auth.userId)))
        .limit(1);
      if (!row) {
        return reply.code(404).send({ error: "not_found", message: "Workout not found." });
      }
      const [hydrated] = await hydrateWorkouts(db, [row]);
      return reply.send({ workout: hydrated });
    }
  );

  app.put(
    "/:id",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Workouts"],
        summary: "Edit a completed workout (sets, reps, weights, exercises, title, notes, gym, times) and recalculate PRs",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateCompletedWorkoutSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(workouts)
        .where(
          and(
            eq(workouts.id, request.params.id),
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "completed")
          )
        )
        .limit(1);
      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Workout not found." });
      }

      const b = request.body;
      const exMap = b.exercises
        ? await resolveWorkoutExerciseIds(db, request.auth.userId, b.exercises)
        : null;

      const oldExerciseRows = await db
        .select({ exerciseId: workoutExercises.exerciseId })
        .from(workoutExercises)
        .where(eq(workoutExercises.workoutId, existing.id));

      const startTime = b.start_time ? new Date(b.start_time) : existing.startTime;
      const endTime = b.end_time ? new Date(b.end_time) : existing.endTime ?? existing.startTime;
      if (Number.isNaN(startTime.getTime()) || Number.isNaN(endTime.getTime())) {
        return reply.code(400).send({ error: "bad_request", message: "Invalid start or end time." });
      }
      if (endTime.getTime() < startTime.getTime()) {
        return reply.code(400).send({ error: "bad_request", message: "End time is before the start time." });
      }
      const timesChanged = b.start_time !== undefined || b.end_time !== undefined;
      // The form has minutes only. New times were typed in where the user is now.
      const minute = (d: Date) => Math.floor(d.getTime() / 60_000);
      const moved = minute(startTime) !== minute(existing.startTime);
      const zone = (timesChanged && !existing.timeZone) || moved ? await zoneForWorkout(request.auth.userId) : existing.timeZone;
      const durationSeconds =
        b.duration_seconds ??
        (timesChanged
          ? Math.round((endTime.getTime() - startTime.getTime()) / 1000)
          : existing.durationSeconds);

      await db.transaction(async (tx) => {
        const updates: Partial<typeof workouts.$inferInsert> = {
          startTime,
          endTime,
          timeZone: zone,
          durationSeconds,
          updatedAt: new Date(),
        };
        if (b.title !== undefined) updates.title = b.title;
        if (b.description !== undefined) updates.description = b.description;
        if (b.gym !== undefined) updates.gymName = b.gym ? b.gym : null;

        // Keep heart-rate data in step with the new times: move the samples with the start time,
        // drop the ones that now fall outside the workout, and recompute avg/min/max.
        const oldSamples = (existing.heartRateSamples ?? null) as Array<{ timestamp: string; bpm: number }> | null;
        if (oldSamples && oldSamples.length > 0 && (timesChanged || b.duration_seconds !== undefined)) {
          const shift = startTime.getTime() - existing.startTime.getTime();
          const windowEnd = startTime.getTime() + durationSeconds * 1000;
          const kept = oldSamples
            .map((smp) => ({ timestamp: new Date(Date.parse(smp.timestamp) + shift).toISOString(), bpm: smp.bpm }))
            .filter((smp) => {
              const t = Date.parse(smp.timestamp);
              return t >= startTime.getTime() && t <= windowEnd;
            });
          const hr = computeHeartRateSummary(kept);
          updates.heartRateSamples = hr.heartRateSamples;
          updates.avgHeartRateBpm = hr.avgHeartRateBpm;
          updates.maxHeartRateBpm = hr.maxHeartRateBpm;
          updates.minHeartRateBpm = hr.minHeartRateBpm;
        }

        if (b.exercises && exMap) {
          const totals = await replaceWorkoutExercises(
            tx as unknown as Database,
            existing.id,
            b.exercises,
            exMap,
            endTime
          );
          updates.totalVolumeKg = totals.totalVolumeKg;
          updates.totalSets = totals.totalSets;
        }

        await tx.update(workouts).set(updates).where(eq(workouts.id, existing.id));

        const postUpdates: Partial<typeof workoutPosts.$inferInsert> = {};
        if (b.title !== undefined) postUpdates.title = b.title;
        if (b.description !== undefined) postUpdates.caption = b.description?.trim() || null;
        if (Object.keys(postUpdates).length > 0) {
          await tx.update(workoutPosts).set(postUpdates).where(eq(workoutPosts.workoutId, existing.id));
        }
      });

      if (b.exercises && exMap) {
        const affected = [
          ...oldExerciseRows.map((r) => r.exerciseId),
          ...Array.from(exMap.values()).map((e) => e.id),
        ];
        await recalculatePersonalRecordsForExercises(db, request.auth.userId, affected);
      }

      const hevy = existing.hevyWorkoutId
        ? await crosspostWorkoutToHevy(db, request.auth.userId, existing.id)
        : { status: "skipped" as const };
      const [row] = await db.select().from(workouts).where(eq(workouts.id, existing.id)).limit(1);
      const [hydrated] = await hydrateWorkouts(db, [row]);
      return reply.send({ workout: hydrated, hevy });
    }
  );

  app.post(
    "/:id/hevy-sync",
    {
      preHandler: [app.authenticate(["workouts:write"]), limit("hevy", 30, 10)],
      schema: {
        tags: ["Workouts"],
        summary: "Send (or re-send) a completed workout to the user's Hevy account",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [row] = await db
        .select({ id: workouts.id })
        .from(workouts)
        .where(and(eq(workouts.id, request.params.id), eq(workouts.userId, request.auth.userId)))
        .limit(1);
      if (!row) return reply.code(404).send({ error: "not_found", message: "Workout not found." });
      const hevy = await crosspostWorkoutToHevy(db, request.auth.userId, row.id, { force: true });
      if (hevy.status === "skipped") {
        return reply.code(400).send({ error: "hevy_not_configured", message: "Add your Hevy API key in Settings first." });
      }
      const [w] = await db.select().from(workouts).where(eq(workouts.id, row.id)).limit(1);
      const [hydrated] = await hydrateWorkouts(db, [w]);
      return reply.send({ workout: hydrated, hevy });
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Workouts"],
        summary: "Delete a workout permanently and recalculate affected PRs",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const affectedExRows = await db
        .select({ exerciseId: workoutExercises.exerciseId })
        .from(workoutExercises)
        .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
        .where(and(eq(workouts.id, request.params.id), eq(workouts.userId, request.auth.userId)));

      const [deleted] = await db
        .delete(workouts)
        .where(and(eq(workouts.id, request.params.id), eq(workouts.userId, request.auth.userId)))
        .returning({ id: workouts.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Workout not found." });
      }

      if (affectedExRows.length > 0) {
        await recalculatePersonalRecordsForExercises(
          db,
          request.auth.userId,
          affectedExRows.map((r) => r.exerciseId)
        );
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );
};
