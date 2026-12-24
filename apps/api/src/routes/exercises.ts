import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  CreateExerciseSchema,
  EquipmentTypeSchema,
  MuscleGroupSchema,
  TrackingTypeSchema,
  UpdateExerciseSchema,
  brzycki1RM,
  epley1RM,
} from "@anvil/shared";
import { getDb, type Database } from "../db/client.js";
import { calcSetMetrics, recalculatePersonalRecordsForExercises } from "../services/pr-engine.js";
import {
  exercises,
  personalRecords,
  routineExercises,
  routineSets,
  routines,
  userExerciseLoads,
  userExerciseNotes,
  workoutExercises,
  workoutSets,
  workouts,
} from "../db/schema.js";

function serializeExercise(ex: typeof exercises.$inferSelect) {
  return {
    id: ex.id,
    user_id: ex.userId,
    slug: ex.slug,
    name: ex.name,
    primary_muscle: ex.primaryMuscle,
    secondary_muscles: ex.secondaryMuscles,
    equipment: ex.equipment,
    tracking_type: ex.trackingType,
    instructions: ex.instructions,
    image_urls: ex.imageUrls ?? [],
    is_custom: ex.isCustom,
    created_at: ex.createdAt.toISOString(),
    updated_at: ex.updatedAt.toISOString(),
  };
}

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80) +
    "-" +
    Math.random().toString(36).slice(2, 6)
  );
}

export const exercisesRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  // Private per-exercise notes: only the owner ever receives them (never part of posts or the feed).
  app.get(
    "/notes",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: { tags: ["Exercises"], summary: "Your private exercise notes", security: [{ bearerAuth: [] }] },
    },
    async (request) => {
      const rows = await getDb()
        .select({ exerciseId: userExerciseNotes.exerciseId, note: userExerciseNotes.note })
        .from(userExerciseNotes)
        .where(eq(userExerciseNotes.userId, request.auth.userId));
      return { notes: Object.fromEntries(rows.map((r) => [r.exerciseId, r.note])) };
    }
  );

  app.put(
    "/:id/note",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Exercises"],
        summary: "Set or clear your private note on an exercise",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ note: z.string().max(5000) }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const { id } = request.params;
      const [ex] = await db
        .select({ id: exercises.id })
        .from(exercises)
        .where(and(eq(exercises.id, id), or(isNull(exercises.userId), eq(exercises.userId, request.auth.userId))))
        .limit(1);
      if (!ex) return reply.status(404).send({ error: "not_found", message: "Exercise not found" });
      const note = request.body.note.trim();
      if (note === "") {
        await db
          .delete(userExerciseNotes)
          .where(and(eq(userExerciseNotes.userId, request.auth.userId), eq(userExerciseNotes.exerciseId, id)));
        return { exercise_id: id, note: "" };
      }
      await db
        .insert(userExerciseNotes)
        .values({ userId: request.auth.userId, exerciseId: id, note })
        .onConflictDoUpdate({
          target: [userExerciseNotes.userId, userExerciseNotes.exerciseId],
          set: { note, updatedAt: new Date() },
        });
      return { exercise_id: id, note };
    }
  );

  app.get(
    "/loads",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: { tags: ["Exercises"], summary: "Your saved starting weights per exercise", security: [{ bearerAuth: [] }] },
    },
    async (request) => {
      const rows = await getDb()
        .select()
        .from(userExerciseLoads)
        .where(eq(userExerciseLoads.userId, request.auth.userId));
      return {
        loads: Object.fromEntries(
          rows.map((r) => [r.exerciseId, { start_weight_kg: r.startWeightKg, plate_sides: r.plateSides }])
        ),
      };
    }
  );

  app.put(
    "/:id/load",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Exercises"],
        summary: "Set or clear what a machine or bar weighs before anything is added",
        description:
          "Logged weights are always totals. With shift_past, the change in starting weight is also applied to this exercise in your completed workouts and routines, and records are recalculated.",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.string().uuid() }),
        body: z.object({
          start_weight_kg: z.number().min(0).max(1000),
          plate_sides: z.number().int().min(0).max(2).default(0),
          shift_past: z.boolean().default(false),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const { id } = request.params;
      const userId = request.auth.userId;
      const { plate_sides, shift_past } = request.body;
      const start = Math.round(request.body.start_weight_kg * 1000) / 1000;
      const [ex] = await db
        .select({ id: exercises.id, trackingType: exercises.trackingType })
        .from(exercises)
        .where(and(eq(exercises.id, id), or(isNull(exercises.userId), eq(exercises.userId, userId))))
        .limit(1);
      if (!ex) return reply.status(404).send({ error: "not_found", message: "Exercise not found" });

      const shifted = await db.transaction(async (tx) => {
        // One change at a time per user and exercise, so a repeated request cannot shift twice.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${userId}:${id}`}))`);
        const mine = and(eq(userExerciseLoads.userId, userId), eq(userExerciseLoads.exerciseId, id));
        const [old] = await tx.select().from(userExerciseLoads).where(mine).limit(1);
        const delta = Math.round((start - (old?.startWeightKg ?? 0)) * 1000) / 1000;

        if (start === 0 && plate_sides === 0) {
          await tx.delete(userExerciseLoads).where(mine);
        } else {
          await tx
            .insert(userExerciseLoads)
            .values({ userId, exerciseId: id, startWeightKg: start, plateSides: plate_sides })
            .onConflictDoUpdate({
              target: [userExerciseLoads.userId, userExerciseLoads.exerciseId],
              set: { startWeightKg: start, plateSides: plate_sides, updatedAt: new Date() },
            });
        }
        if (!shift_past || delta === 0) return 0;

        const move = (kg: number) => Math.max(0, Math.round((kg + delta) * 1000) / 1000);
        const sets = await tx
          .select({
            id: workoutSets.id,
            workoutId: workouts.id,
            weightKg: workoutSets.weightKg,
            reps: workoutSets.reps,
            setType: workoutSets.setType,
            isCompleted: workoutSets.isCompleted,
          })
          .from(workoutSets)
          .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
          .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
          .where(
            and(
              eq(workouts.userId, userId),
              eq(workouts.status, "completed"),
              eq(workoutExercises.exerciseId, id),
              isNotNull(workoutSets.weightKg)
            )
          );
        for (const s of sets) {
          const weightKg = move(s.weightKg as number);
          await tx
            .update(workoutSets)
            .set({ weightKg, ...calcSetMetrics(weightKg, s.reps, s.setType, s.isCompleted, ex.trackingType) })
            .where(eq(workoutSets.id, s.id));
        }
        const workoutIds = [...new Set(sets.map((s) => s.workoutId))];
        if (workoutIds.length > 0) {
          await tx
            .update(workouts)
            .set({
              totalVolumeKg: sql`(select coalesce(sum(${workoutSets.setVolumeKg}), 0) from ${workoutSets}
                inner join ${workoutExercises} on ${workoutSets.workoutExerciseId} = ${workoutExercises.id}
                where ${workoutExercises.workoutId} = "workouts"."id" and ${workoutSets.isCompleted} and ${workoutSets.setType} <> 'warmup')`,
            })
            .where(inArray(workouts.id, workoutIds));
        }

        const planned = await tx
          .select({ id: routineSets.id, weightKg: routineSets.targetWeightKg })
          .from(routineSets)
          .innerJoin(routineExercises, eq(routineSets.routineExerciseId, routineExercises.id))
          .innerJoin(routines, eq(routineExercises.routineId, routines.id))
          .where(and(eq(routines.userId, userId), eq(routineExercises.exerciseId, id), isNotNull(routineSets.targetWeightKg)));
        for (const p of planned) {
          await tx.update(routineSets).set({ targetWeightKg: move(p.weightKg as number) }).where(eq(routineSets.id, p.id));
        }

        if (sets.length > 0) await recalculatePersonalRecordsForExercises(tx as unknown as Database, userId, [id]);
        return sets.length;
      });
      return { exercise_id: id, start_weight_kg: start, plate_sides, sets_shifted: shifted };
    }
  );

  app.get(
    "/",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Exercises"],
        summary: "Search and filter exercise library",
        description:
          "Returns built-in seeded exercises plus the authenticated user's custom exercises. Also readable with routines:write scope.",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          q: z.string().optional(),
          muscle_group: MuscleGroupSchema.optional(),
          equipment: EquipmentTypeSchema.optional(),
          tracking_type: TrackingTypeSchema.optional(),
          include_custom: z
            .union([z.boolean(), z.enum(["true", "false"])])
            .optional()
            .transform((v) => v !== false && v !== "false"),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const { q, muscle_group, equipment, tracking_type, include_custom } = request.query;
      const conds = [
        include_custom
          ? or(isNull(exercises.userId), eq(exercises.userId, request.auth.userId))
          : isNull(exercises.userId),
      ];

      if (q && q.trim()) {
        const pattern = `%${q.trim()}%`;
        conds.push(or(ilike(exercises.name, pattern), ilike(exercises.slug, pattern)));
      }
      if (muscle_group) {
        conds.push(eq(exercises.primaryMuscle, muscle_group));
      }
      if (equipment) {
        conds.push(eq(exercises.equipment, equipment));
      }
      if (tracking_type) {
        conds.push(eq(exercises.trackingType, tracking_type));
      }

      const rows = await db
        .select()
        .from(exercises)
        .where(and(...conds))
        .orderBy(asc(exercises.name));

      return { exercises: rows.map(serializeExercise), count: rows.length };
    }
  );

  app.get(
    "/:id",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Exercises"],
        summary: "Get exercise details and current personal records",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [ex] = await db
        .select()
        .from(exercises)
        .where(
          and(
            eq(exercises.id, request.params.id),
            or(isNull(exercises.userId), eq(exercises.userId, request.auth.userId))
          )
        )
        .limit(1);
      if (!ex) {
        return reply.code(404).send({ error: "not_found", message: "Exercise not found." });
      }

      const prs = await db
        .select()
        .from(personalRecords)
        .where(
          and(eq(personalRecords.userId, request.auth.userId), eq(personalRecords.exerciseId, ex.id))
        )
        .orderBy(desc(personalRecords.value));

      const bestByType: Record<string, { value: number; achieved_at: string; workout_id: string }> = {};
      for (const pr of prs) {
        if (!bestByType[pr.recordType]) {
          bestByType[pr.recordType] = {
            value: pr.value,
            achieved_at: pr.achievedAt.toISOString(),
            workout_id: pr.workoutId,
          };
        }
      }

      return reply.send({
        exercise: serializeExercise(ex),
        personal_records: bestByType,
      });
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Exercises"],
        summary: "Create a custom exercise",
        security: [{ bearerAuth: [] }],
        body: CreateExerciseSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const [created] = await db
        .insert(exercises)
        .values({
          userId: request.auth.userId,
          slug: slugify(b.name),
          name: b.name.trim(),
          primaryMuscle: b.primary_muscle,
          secondaryMuscles: b.secondary_muscles,
          equipment: b.equipment,
          trackingType: b.tracking_type,
          instructions: b.instructions ?? null,
          imageUrls: b.image_urls ?? [],
          isCustom: true,
        })
        .returning();

      return reply.code(201).send({ exercise: serializeExercise(created) });
    }
  );

  app.put(
    "/:id",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Exercises"],
        summary: "Update a custom exercise",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateExerciseSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const updates: Partial<typeof exercises.$inferInsert> = { updatedAt: new Date() };
      if (b.name !== undefined) updates.name = b.name.trim();
      if (b.primary_muscle !== undefined) updates.primaryMuscle = b.primary_muscle;
      if (b.secondary_muscles !== undefined) updates.secondaryMuscles = b.secondary_muscles;
      if (b.equipment !== undefined) updates.equipment = b.equipment;
      if (b.tracking_type !== undefined) updates.trackingType = b.tracking_type;
      if (b.instructions !== undefined) updates.instructions = b.instructions;
      if (b.image_urls !== undefined) updates.imageUrls = b.image_urls;

      const [updated] = await db
        .update(exercises)
        .set(updates)
        .where(
          and(
            eq(exercises.id, request.params.id),
            eq(exercises.userId, request.auth.userId),
            eq(exercises.isCustom, true)
          )
        )
        .returning();

      if (!updated) {
        return reply.code(404).send({
          error: "not_found",
          message: "Custom exercise not found or not editable.",
        });
      }
      return reply.send({ exercise: serializeExercise(updated) });
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate(["workouts:write"])],
      schema: {
        tags: ["Exercises"],
        summary: "Delete a custom exercise",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(exercises)
        .where(
          and(
            eq(exercises.id, request.params.id),
            eq(exercises.userId, request.auth.userId),
            eq(exercises.isCustom, true)
          )
        )
        .returning({ id: exercises.id });
      if (!deleted) {
        return reply.code(404).send({
          error: "not_found",
          message: "Custom exercise not found.",
        });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );

  app.get(
    "/:id/previous-sets",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Exercises"],
        summary: "Get ghost sets from most recent completed workout for this exercise",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request) => {
      const db = getDb();
      const [latestWe] = await db
        .select({
          weId: workoutExercises.id,
          workoutId: workouts.id,
          workoutTitle: workouts.title,
          endTime: workouts.endTime,
          startTime: workouts.startTime,
        })
        .from(workoutExercises)
        .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
        .where(
          and(
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "completed"),
            eq(workoutExercises.exerciseId, request.params.id)
          )
        )
        .orderBy(desc(workouts.endTime), desc(workouts.startTime))
        .limit(1);

      if (!latestWe) {
        return { workout_id: null, performed_at: null, sets: [] };
      }

      const sets = await db
        .select()
        .from(workoutSets)
        .where(eq(workoutSets.workoutExerciseId, latestWe.weId))
        .orderBy(asc(workoutSets.setIndex));

      return {
        workout_id: latestWe.workoutId,
        workout_title: latestWe.workoutTitle,
        performed_at: (latestWe.endTime ?? latestWe.startTime).toISOString(),
        sets: sets.map((s) => ({
          set_index: s.setIndex,
          set_type: s.setType,
          weight_kg: s.weightKg !== null ? Number(s.weightKg) : null,
          reps: s.reps,
          distance_km: s.distanceKm !== null ? Number(s.distanceKm) : null,
          duration_seconds: s.durationSeconds,
          rpe: s.rpe !== null ? Number(s.rpe) : null,
        })),
      };
    }
  );

  app.get(
    "/:id/history",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Exercises"],
        summary: "Get chronological performance and 1RM progression history for an exercise",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(200).default(50),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [ex] = await db
        .select()
        .from(exercises)
        .where(
          and(
            eq(exercises.id, request.params.id),
            or(isNull(exercises.userId), eq(exercises.userId, request.auth.userId))
          )
        )
        .limit(1);
      if (!ex) {
        return reply.code(404).send({ error: "not_found", message: "Exercise not found." });
      }

      const weRows = await db
        .select({
          weId: workoutExercises.id,
          workoutId: workouts.id,
          workoutTitle: workouts.title,
          startTime: workouts.startTime,
          endTime: workouts.endTime,
          notes: workoutExercises.notes,
        })
        .from(workoutExercises)
        .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
        .where(
          and(
            eq(workouts.userId, request.auth.userId),
            eq(workouts.status, "completed"),
            eq(workoutExercises.exerciseId, ex.id)
          )
        )
        .orderBy(desc(workouts.endTime), desc(workouts.startTime))
        .limit(request.query.limit);

      if (weRows.length === 0) {
        return reply.send({ exercise: serializeExercise(ex), sessions: [], progression: [] });
      }

      const weIds = weRows.map((r) => r.weId);
      const workoutIds = Array.from(new Set(weRows.map((r) => r.workoutId)));

      const allSets = await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, weIds))
        .orderBy(asc(workoutSets.setIndex));

      const allPrs = await db
        .select()
        .from(personalRecords)
        .where(
          and(
            eq(personalRecords.userId, request.auth.userId),
            eq(personalRecords.exerciseId, ex.id),
            inArray(personalRecords.workoutId, workoutIds)
          )
        );

      const sessions = weRows.map((r) => {
        const sets = allSets.filter((s) => s.workoutExerciseId === r.weId);
        const completedWork = sets.filter((s) => s.isCompleted && s.setType !== "warmup");
        let bestWeight = 0;
        let bestEpley = 0;
        let bestBrzycki = 0;
        let totalVolume = 0;

        for (const s of completedWork) {
          const w = s.weightKg !== null ? Number(s.weightKg) : 0;
          const reps = s.reps ?? 0;
          if (w > bestWeight) bestWeight = w;
          const ep = epley1RM(w, reps);
          const br = brzycki1RM(w, reps);
          if (ep > bestEpley) bestEpley = ep;
          if (br > bestBrzycki) bestBrzycki = br;
          totalVolume += s.setVolumeKg ?? 0;
        }

        const prs = allPrs
          .filter((p) => p.workoutId === r.workoutId)
          .map((p) => ({
            id: p.id,
            record_type: p.recordType,
            value: p.value,
            previous_value: p.previousValue,
          }));

        return {
          workout_id: r.workoutId,
          workout_title: r.workoutTitle,
          performed_at: (r.endTime ?? r.startTime).toISOString(),
          notes: r.notes,
          best_weight_kg: bestWeight,
          best_epley_1rm_kg: bestEpley,
          best_brzycki_1rm_kg: bestBrzycki,
          session_volume_kg: Math.round(totalVolume * 100) / 100,
          prs,
          sets: sets.map((s) => ({
            id: s.id,
            set_index: s.setIndex,
            set_type: s.setType,
            weight_kg: s.weightKg !== null ? Number(s.weightKg) : null,
            reps: s.reps,
            distance_km: s.distanceKm !== null ? Number(s.distanceKm) : null,
            duration_seconds: s.durationSeconds,
            rpe: s.rpe !== null ? Number(s.rpe) : null,
            is_completed: s.isCompleted,
            estimated_1rm_kg: s.estimated1rmKg,
            set_volume_kg: s.setVolumeKg,
          })),
        };
      });

      const progression = sessions
        .slice()
        .reverse()
        .map((s) => ({
          date: s.performed_at.slice(0, 10),
          workout_id: s.workout_id,
          best_weight_kg: s.best_weight_kg,
          epley_1rm_kg: s.best_epley_1rm_kg,
          brzycki_1rm_kg: s.best_brzycki_1rm_kg,
          session_volume_kg: s.session_volume_kg,
        }));

      return reply.send({
        exercise: serializeExercise(ex),
        sessions,
        progression,
      });
    }
  );
};
