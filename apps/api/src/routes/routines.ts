import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import {
  CreateRoutineSchema,
  ReorderIdsSchema,
  UpdateRoutineSchema,
  type RoutineExerciseInputSchema,
} from "@anvil/shared";
import { getDb, type Database } from "../db/client.js";
import { limit } from "../services/rate-limit.js";
import {
  exercises,
  routineExercises,
  routineFolders,
  routineSets,
  routines,
} from "../db/schema.js";
import {
  importHevyRoutinesFromApi,
  importHevyRoutinesFromCsv,
  importHevyRoutinesFromText,
} from "../services/hevy-routines.js";

type RoutineExerciseInput = z.infer<typeof RoutineExerciseInputSchema>;

/** The folder if it is theirs. */
export async function ownFolderId(db: Database, userId: string, folderId: string): Promise<string> {
  const [mine] = await db
    .select({ id: routineFolders.id })
    .from(routineFolders)
    .where(and(eq(routineFolders.id, folderId), eq(routineFolders.userId, userId)))
    .limit(1);
  if (!mine) throw Object.assign(new Error("Folder not found."), { statusCode: 404 });
  return mine.id;
}

async function resolveFolderId(
  db: Database,
  userId: string,
  folderId?: string | null,
  folderName?: string | null
): Promise<string | null> {
  if (folderId) return ownFolderId(db, userId, folderId);
  if (!folderName || !folderName.trim()) return null;

  const trimmed = folderName.trim();
  const [existing] = await db
    .select({ id: routineFolders.id })
    .from(routineFolders)
    .where(and(eq(routineFolders.userId, userId), eq(routineFolders.name, trimmed)))
    .limit(1);
  if (existing) return existing.id;

  const [created] = await db
    .insert(routineFolders)
    .values({ userId, name: trimmed, sortOrder: 0 })
    .returning({ id: routineFolders.id });
  return created.id;
}

async function resolveExerciseIds(
  db: Database,
  userId: string,
  items: RoutineExerciseInput[]
): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  const available = await db
    .select({ id: exercises.id, slug: exercises.slug })
    .from(exercises)
    .where(or(isNull(exercises.userId), eq(exercises.userId, userId)));
  const byId = new Set(available.map((e) => e.id));
  const bySlug = new Map(available.map((e) => [e.slug, e.id]));

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.exercise_id && byId.has(item.exercise_id)) {
      map.set(i, item.exercise_id);
    } else if (item.exercise_slug && bySlug.has(item.exercise_slug)) {
      map.set(i, bySlug.get(item.exercise_slug)!);
    } else {
      const err = new Error(
        `Exercise at index ${i} could not be resolved. Provide a valid exercise_id or exercise_slug.`
      ) as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
  }
  return map;
}

export async function hydrateRoutines(db: Database, routineRows: (typeof routines.$inferSelect)[]) {
  if (routineRows.length === 0) return [];
  const routineIds = routineRows.map((r) => r.id);

  const reRows = await db
    .select({
      re: routineExercises,
      exercise: exercises,
    })
    .from(routineExercises)
    .innerJoin(exercises, eq(routineExercises.exerciseId, exercises.id))
    .where(inArray(routineExercises.routineId, routineIds))
    .orderBy(asc(routineExercises.orderIndex));

  const reIds = reRows.map((x) => x.re.id);
  const rsRows =
    reIds.length > 0
      ? await db
          .select()
          .from(routineSets)
          .where(inArray(routineSets.routineExerciseId, reIds))
          .orderBy(asc(routineSets.setIndex))
      : [];

  return routineRows.map((r) => {
    const exList = reRows
      .filter((x) => x.re.routineId === r.id)
      .map((x) => ({
        id: x.re.id,
        exercise_id: x.re.exerciseId,
        exercise_slug: x.exercise.slug,
        exercise_name: x.exercise.name,
        primary_muscle: x.exercise.primaryMuscle,
        secondary_muscles: x.exercise.secondaryMuscles,
        equipment: x.exercise.equipment,
        tracking_type: x.exercise.trackingType,
        image_urls: x.exercise.imageUrls ?? [],
        order_index: x.re.orderIndex,
        superset_id: x.re.supersetId,
        rest_seconds: x.re.restSeconds,
        notes: x.re.notes,
        sets: rsRows
          .filter((s) => s.routineExerciseId === x.re.id)
          .map((s) => ({
            id: s.id,
            set_index: s.setIndex,
            set_type: s.setType,
            target_weight_kg: s.targetWeightKg !== null ? Number(s.targetWeightKg) : null,
            target_reps: s.targetReps,
            target_reps_min: s.targetRepsMin,
            target_reps_max: s.targetRepsMax,
            target_distance_km: s.targetDistanceKm !== null ? Number(s.targetDistanceKm) : null,
            target_duration_seconds: s.targetDurationSeconds,
            target_rpe: s.targetRpe !== null ? Number(s.targetRpe) : null,
          })),
      }));

    return {
      id: r.id,
      folder_id: r.folderId,
      name: r.name,
      notes: r.notes,
      sort_order: r.sortOrder,
      is_archived: r.isArchived,
      created_at: r.createdAt.toISOString(),
      updated_at: r.updatedAt.toISOString(),
      exercises: exList,
    };
  });
}

export const routinesRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    {
      preHandler: [app.authenticate(["routines:read"])],
      schema: {
        tags: ["Routines"],
        summary: "List routines with full nested exercises, supersets, and target sets",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          folder_id: z.string().optional(),
          include_archived: z
            .union([z.boolean(), z.enum(["true", "false"])])
            .optional()
            .transform((v) => v === true || v === "true"),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const conds = [eq(routines.userId, request.auth.userId)];
      if (!request.query.include_archived) {
        conds.push(eq(routines.isArchived, false));
      }
      if (request.query.folder_id === "none") {
        conds.push(isNull(routines.folderId));
      } else if (request.query.folder_id) {
        conds.push(eq(routines.folderId, request.query.folder_id));
      }

      const rows = await db
        .select()
        .from(routines)
        .where(and(...conds))
        .orderBy(asc(routines.sortOrder), asc(routines.createdAt));

      const hydrated = await hydrateRoutines(db, rows);
      return { routines: hydrated };
    }
  );

  app.get(
    "/:id",
    {
      preHandler: [app.authenticate(["routines:read"])],
      schema: {
        tags: ["Routines"],
        summary: "Get a single routine by ID",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [row] = await db
        .select()
        .from(routines)
        .where(and(eq(routines.id, request.params.id), eq(routines.userId, request.auth.userId)))
        .limit(1);
      if (!row) {
        return reply.code(404).send({ error: "not_found", message: "Routine not found." });
      }
      const [hydrated] = await hydrateRoutines(db, [row]);
      return reply.send({ routine: hydrated });
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Create a structured routine (AI-friendly single payload)",
        description:
          "Accepts folder_id OR folder_name (auto-creates folder if missing). Each exercise accepts exercise_id OR exercise_slug, order_index, 0-based superset_id for supersets, nullable rest_seconds, notes, and 0-based target sets.",
        security: [{ bearerAuth: [] }],
        body: CreateRoutineSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const exIdMap = await resolveExerciseIds(db, request.auth.userId, b.exercises);

      const created = await db.transaction(async (tx) => {
        const folderId = await resolveFolderId(
          tx as unknown as Database,
          request.auth.userId,
          b.folder_id,
          b.folder_name
        );

        const [routine] = await tx
          .insert(routines)
          .values({
            userId: request.auth.userId,
            folderId,
            name: b.name.trim(),
            notes: b.notes ?? null,
            sortOrder: b.sort_order ?? 0,
          })
          .returning();

        for (let i = 0; i < b.exercises.length; i++) {
          const item = b.exercises[i];
          const [re] = await tx
            .insert(routineExercises)
            .values({
              routineId: routine.id,
              exerciseId: exIdMap.get(i)!,
              orderIndex: item.order_index ?? i,
              supersetId: item.superset_id ?? null,
              restSeconds: item.rest_seconds ?? null,
              notes: item.notes ?? null,
            })
            .returning();

          if (item.sets.length > 0) {
            await tx.insert(routineSets).values(
              item.sets.map((s, j) => ({
                routineExerciseId: re.id,
                setIndex: s.set_index ?? j,
                setType: s.set_type ?? "normal",
                targetWeightKg: s.target_weight_kg ?? null,
                targetReps: s.target_reps ?? null,
                targetRepsMin: s.target_reps_min ?? null,
                targetRepsMax: s.target_reps_max ?? null,
                targetDistanceKm: s.target_distance_km ?? null,
                targetDurationSeconds: s.target_duration_seconds ?? null,
                targetRpe: s.target_rpe ?? null,
              }))
            );
          }
        }
        return routine;
      });

      const [hydrated] = await hydrateRoutines(db, [created]);
      return reply.code(201).send({ routine: hydrated });
    }
  );

  app.put(
    "/reorder",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Reorder routines and optionally move them between folders",
        security: [{ bearerAuth: [] }],
        body: ReorderIdsSchema,
      },
    },
    async (request) => {
      const db = getDb();
      const folderIds = new Set(request.body.items.map((i) => i.folder_id).filter((id): id is string => Boolean(id)));
      for (const id of folderIds) await ownFolderId(db, request.auth.userId, id);
      await db.transaction(async (tx) => {
        for (const item of request.body.items) {
          const updates: Partial<typeof routines.$inferInsert> = {
            sortOrder: item.sort_order,
            updatedAt: new Date(),
          };
          if (item.folder_id !== undefined) updates.folderId = item.folder_id;
          await tx
            .update(routines)
            .set(updates)
            .where(and(eq(routines.id, item.id), eq(routines.userId, request.auth.userId)));
        }
      });
      return { ok: true };
    }
  );

  app.put(
    "/:id",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Atomically update a routine including exercises, supersets, and sets",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateRoutineSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(routines)
        .where(and(eq(routines.id, request.params.id), eq(routines.userId, request.auth.userId)))
        .limit(1);
      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Routine not found." });
      }

      const b = request.body;
      const exIdMap = b.exercises
        ? await resolveExerciseIds(db, request.auth.userId, b.exercises)
        : null;

      const updated = await db.transaction(async (tx) => {
        const updates: Partial<typeof routines.$inferInsert> = { updatedAt: new Date() };
        if (b.name !== undefined) updates.name = b.name.trim();
        if (b.notes !== undefined) updates.notes = b.notes;
        if (b.sort_order !== undefined) updates.sortOrder = b.sort_order;
        if (b.is_archived !== undefined) updates.isArchived = b.is_archived;

        if (b.folder_id !== undefined || b.folder_name !== undefined) {
          updates.folderId = await resolveFolderId(
            tx as unknown as Database,
            request.auth.userId,
            b.folder_id,
            b.folder_name
          );
        }

        const [routine] = await tx
          .update(routines)
          .set(updates)
          .where(eq(routines.id, existing.id))
          .returning();

        if (b.exercises && exIdMap) {
          await tx.delete(routineExercises).where(eq(routineExercises.routineId, existing.id));
          for (let i = 0; i < b.exercises.length; i++) {
            const item = b.exercises[i];
            const [re] = await tx
              .insert(routineExercises)
              .values({
                routineId: existing.id,
                exerciseId: exIdMap.get(i)!,
                orderIndex: item.order_index ?? i,
                supersetId: item.superset_id ?? null,
                restSeconds: item.rest_seconds ?? null,
                notes: item.notes ?? null,
              })
              .returning();

            if (item.sets.length > 0) {
              await tx.insert(routineSets).values(
                item.sets.map((s, j) => ({
                  routineExerciseId: re.id,
                  setIndex: s.set_index ?? j,
                  setType: s.set_type ?? "normal",
                  targetWeightKg: s.target_weight_kg ?? null,
                  targetReps: s.target_reps ?? null,
                  targetRepsMin: s.target_reps_min ?? null,
                  targetRepsMax: s.target_reps_max ?? null,
                  targetDistanceKm: s.target_distance_km ?? null,
                  targetDurationSeconds: s.target_duration_seconds ?? null,
                  targetRpe: s.target_rpe ?? null,
                }))
              );
            }
          }
        }

        return routine;
      });

      const [hydrated] = await hydrateRoutines(db, [updated]);
      return reply.send({ routine: hydrated });
    }
  );

  app.post(
    "/:id/duplicate",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Duplicate an existing routine",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [existing] = await db
        .select()
        .from(routines)
        .where(and(eq(routines.id, request.params.id), eq(routines.userId, request.auth.userId)))
        .limit(1);
      if (!existing) {
        return reply.code(404).send({ error: "not_found", message: "Routine not found." });
      }
      const [source] = await hydrateRoutines(db, [existing]);

      const copy = await db.transaction(async (tx) => {
        const [newRoutine] = await tx
          .insert(routines)
          .values({
            userId: request.auth.userId,
            folderId: existing.folderId,
            name: `${existing.name} (Copy)`,
            notes: existing.notes,
            sortOrder: existing.sortOrder + 1,
          })
          .returning();

        for (let i = 0; i < source.exercises.length; i++) {
          const ex = source.exercises[i];
          const [re] = await tx
            .insert(routineExercises)
            .values({
              routineId: newRoutine.id,
              exerciseId: ex.exercise_id,
              orderIndex: i,
              supersetId: ex.superset_id,
              restSeconds: ex.rest_seconds,
              notes: ex.notes,
            })
            .returning();

          if (ex.sets.length > 0) {
            await tx.insert(routineSets).values(
              ex.sets.map((s) => ({
                routineExerciseId: re.id,
                setIndex: s.set_index,
                setType: s.set_type,
                targetWeightKg: s.target_weight_kg,
                targetReps: s.target_reps,
                targetRepsMin: s.target_reps_min,
                targetRepsMax: s.target_reps_max,
                targetDistanceKm: s.target_distance_km,
                targetDurationSeconds: s.target_duration_seconds,
                targetRpe: s.target_rpe,
              }))
            );
          }
        }
        return newRoutine;
      });

      const [hydrated] = await hydrateRoutines(db, [copy]);
      return reply.code(201).send({ routine: hydrated });
    }
  );

  app.patch(
    "/:id/archive",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Archive or unarchive a routine",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: z.object({ is_archived: z.boolean() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [updated] = await db
        .update(routines)
        .set({ isArchived: request.body.is_archived, updatedAt: new Date() })
        .where(and(eq(routines.id, request.params.id), eq(routines.userId, request.auth.userId)))
        .returning();
      if (!updated) {
        return reply.code(404).send({ error: "not_found", message: "Routine not found." });
      }
      return reply.send({ ok: true, id: updated.id, is_archived: updated.isArchived });
    }
  );

  app.post(
    "/import/hevy-api",
    {
      preHandler: [app.authenticate(["routines:write"]), limit("import", 30, 60)],
      schema: {
        tags: ["Routines"],
        summary: "Import all routine folders and routines directly from the Hevy API",
        security: [{ bearerAuth: [] }],
        body: z.object({ api_key: z.string().min(6).max(200) }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      try {
        const summary = await importHevyRoutinesFromApi(
          db,
          request.auth.userId,
          request.body.api_key
        );
        return reply.send(summary);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode ?? 500;
        return reply.code(status).send({
          error: "hevy_import_failed",
          message: err instanceof Error ? err.message : "Failed to import routines from Hevy API.",
        });
      }
    }
  );

  app.post(
    "/import/hevy-text",
    {
      preHandler: [app.authenticate(["routines:write"]), limit("import", 30, 60)],
      schema: {
        tags: ["Routines"],
        summary: "Import Hevy routine from pasted share text, Hevy JSON, or share URL",
        security: [{ bearerAuth: [] }],
        body: z.object({
          text: z.string().min(3).max(50_000),
          folder_name: z.string().max(100).nullable().optional(),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      try {
        const summary = await importHevyRoutinesFromText(
          db,
          request.auth.userId,
          request.body.text,
          request.body.folder_name
        );
        return reply.send(summary);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode ?? 400;
        return reply.code(status).send({
          error: "hevy_import_failed",
          message: err instanceof Error ? err.message : "Failed to parse Hevy routine text.",
        });
      }
    }
  );

  app.post(
    "/import/hevy-csv",
    {
      bodyLimit: 12 * 1024 * 1024,
      preHandler: [app.authenticate(["routines:write"]), limit("import", 30, 60)],
      schema: {
        tags: ["Routines"],
        summary: "Extract reusable routine templates from a Hevy 14-column workout_data.csv export",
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
      const db = getDb();
      let csvText = "";
      let folderName: string | undefined;
      let selectedTitles: string[] | undefined;

      const contentType = request.headers["content-type"] ?? "";
      if (contentType.includes("multipart/form-data")) {
        const parts = request.parts();
        for await (const part of parts) {
          if (part.type === "file") {
            const buf = await part.toBuffer();
            csvText = buf.toString("utf8");
          } else if (part.fieldname === "folder_name") {
            folderName = String(part.value ?? "").trim() || undefined;
          } else if (part.fieldname === "titles") {
            try {
              const parsed = JSON.parse(String(part.value ?? "[]"));
              if (Array.isArray(parsed)) {
                selectedTitles = parsed.map((x) => String(x));
              }
            } catch {
              // ignore malformed titles JSON
            }
          }
        }
      } else if (typeof request.body === "object" && request.body !== null) {
        const body = request.body as { csv?: string; folder_name?: string; titles?: string[] };
        csvText = body.csv ?? "";
        folderName = body.folder_name;
        selectedTitles = body.titles;
      }

      if (!csvText.trim()) {
        return reply.code(400).send({
          error: "missing_csv",
          message: "Upload a Hevy workout_data.csv file.",
        });
      }

      try {
        const summary = await importHevyRoutinesFromCsv(db, request.auth.userId, csvText, {
          dryRun: request.query.dry_run,
          selectedTitles,
          folderName,
        });
        return reply.send(summary);
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode ?? 400;
        return reply.code(status).send({
          error: "hevy_csv_import_failed",
          message: err instanceof Error ? err.message : "Failed to parse Hevy CSV.",
        });
      }
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Delete a routine permanently",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(routines)
        .where(and(eq(routines.id, request.params.id), eq(routines.userId, request.auth.userId)))
        .returning({ id: routines.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Routine not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );
};
