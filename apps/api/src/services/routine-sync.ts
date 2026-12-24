import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../db/client.js";
import {
  routineExercises,
  routineFolders,
  routineSets,
  routines,
  workoutExercises,
  workoutSets,
  workouts,
} from "../db/schema.js";

export interface RoutineDiffResult {
  routineDiffDetected: boolean;
  summary: string[];
}

function numsDiffer(a: number | null | undefined, b: number | null | undefined): boolean {
  const va = a !== null && a !== undefined ? Number(a) : null;
  const vb = b !== null && b !== undefined ? Number(b) : null;
  if (va === null && vb === null) return false;
  if (va === null || vb === null) return true;
  return Math.abs(va - vb) > 0.001;
}

export async function compareWorkoutToRoutine(
  db: Database,
  workoutId: string,
  routineId: string
): Promise<RoutineDiffResult> {
  const wExercises = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(asc(workoutExercises.orderIndex));

  const rExercises = await db
    .select()
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.orderIndex));

  const summary: string[] = [];

  if (wExercises.length !== rExercises.length) {
    summary.push(`Exercise count changed (${rExercises.length} → ${wExercises.length})`);
  }

  const wSetsAll = wExercises.length
    ? await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, wExercises.map((e) => e.id)))
        .orderBy(asc(workoutSets.setIndex))
    : [];

  const rSetsAll = rExercises.length
    ? await db
        .select()
        .from(routineSets)
        .where(inArray(routineSets.routineExerciseId, rExercises.map((e) => e.id)))
        .orderBy(asc(routineSets.setIndex))
    : [];

  const len = Math.min(wExercises.length, rExercises.length);
  for (let i = 0; i < len; i++) {
    const we = wExercises[i];
    const re = rExercises[i];
    if (we.exerciseId !== re.exerciseId) {
      summary.push(`Exercise #${i + 1} was swapped or reordered`);
      continue;
    }
    if ((we.supersetId ?? null) !== (re.supersetId ?? null)) {
      summary.push(`Superset grouping changed on exercise #${i + 1}`);
    }
    if ((we.restSeconds ?? null) !== (re.restSeconds ?? null)) {
      summary.push(
        `Rest timer changed on exercise #${i + 1} (${re.restSeconds ?? "off"}s → ${we.restSeconds ?? "off"}s)`
      );
    }

    const ws = wSetsAll.filter((s) => s.workoutExerciseId === we.id);
    const rs = rSetsAll.filter((s) => s.routineExerciseId === re.id);
    if (ws.length !== rs.length) {
      summary.push(`Set count changed on exercise #${i + 1} (${rs.length} → ${ws.length})`);
      continue;
    }

    let valuesChanged = false;
    for (let j = 0; j < ws.length; j++) {
      const wSet = ws[j];
      const rSet = rs[j];
      if (
        wSet.setType !== rSet.setType ||
        numsDiffer(wSet.weightKg, rSet.targetWeightKg) ||
        numsDiffer(wSet.reps, rSet.targetReps) ||
        numsDiffer(wSet.rpe, rSet.targetRpe) ||
        numsDiffer(wSet.durationSeconds, rSet.targetDurationSeconds) ||
        numsDiffer(wSet.distanceKm, rSet.targetDistanceKm)
      ) {
        valuesChanged = true;
        break;
      }
    }
    if (valuesChanged) {
      summary.push(`Weights, reps, RPE, or set types updated on exercise #${i + 1}`);
    }
  }

  return {
    routineDiffDetected: summary.length > 0,
    summary,
  };
}

export async function syncRoutineFromWorkout(
  db: Database,
  workoutId: string,
  routineId: string,
  userId: string
): Promise<boolean> {
  const [routine] = await db
    .select()
    .from(routines)
    .where(eq(routines.id, routineId))
    .limit(1);

  if (!routine || routine.userId !== userId) return false;

  const wExercises = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workoutId))
    .orderBy(asc(workoutExercises.orderIndex));

  const wSetsAll = wExercises.length
    ? await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, wExercises.map((e) => e.id)))
        .orderBy(asc(workoutSets.setIndex))
    : [];

  // Keep the routine's own cues; the workout's note belongs to the post, not the routine.
  const cueRows = await db
    .select({ id: routineExercises.id, exerciseId: routineExercises.exerciseId, notes: routineExercises.notes })
    .from(routineExercises)
    .where(eq(routineExercises.routineId, routineId))
    .orderBy(asc(routineExercises.orderIndex));
  const oldSets = cueRows.length
    ? await db
        .select()
        .from(routineSets)
        .where(inArray(routineSets.routineExerciseId, cueRows.map((r) => r.id)))
    : [];
  const takeOld = (exerciseId: string) => {
    const i = cueRows.findIndex((r) => r.exerciseId === exerciseId);
    return i < 0 ? null : cueRows.splice(i, 1)[0];
  };

  await db.transaction(async (tx) => {
    await tx.delete(routineExercises).where(eq(routineExercises.routineId, routineId));

    for (let i = 0; i < wExercises.length; i++) {
      const we = wExercises[i];
      const old = takeOld(we.exerciseId);
      const [insertedRe] = await tx
        .insert(routineExercises)
        .values({
          routineId,
          exerciseId: we.exerciseId,
          orderIndex: i,
          supersetId: we.supersetId,
          restSeconds: we.restSeconds,
          notes: old?.notes ?? null,
        })
        .returning();

      const sets = wSetsAll.filter((s) => s.workoutExerciseId === we.id);
      if (sets.length > 0) {
        await tx.insert(routineSets).values(
          sets.map((s, j) => ({
            routineExerciseId: insertedRe.id,
            setIndex: j,
            setType: s.setType,
            targetWeightKg: s.weightKg,
            targetReps: s.reps,
            targetRepsMin: oldSets.find((o) => o.routineExerciseId === old?.id && o.setIndex === j)?.targetRepsMin ?? null,
            targetRepsMax: oldSets.find((o) => o.routineExerciseId === old?.id && o.setIndex === j)?.targetRepsMax ?? null,
            targetDistanceKm: s.distanceKm,
            targetDurationSeconds: s.durationSeconds,
            targetRpe: s.rpe,
          }))
        );
      }
    }

    await tx
      .update(routines)
      .set({ updatedAt: new Date() })
      .where(eq(routines.id, routineId));
  });

  return true;
}

export async function createRoutineFromWorkout(
  db: Database,
  userId: string,
  workoutId: string,
  opts?: { name?: string; folderId?: string | null; folderName?: string | null }
) {
  const [workout] = await db
    .select()
    .from(workouts)
    .where(and(eq(workouts.id, workoutId), eq(workouts.userId, userId)))
    .limit(1);

  if (!workout) return null;

  const wExercises = await db
    .select()
    .from(workoutExercises)
    .where(eq(workoutExercises.workoutId, workout.id))
    .orderBy(asc(workoutExercises.orderIndex));

  const wSetsAll = wExercises.length
    ? await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.workoutExerciseId, wExercises.map((e) => e.id)))
        .orderBy(asc(workoutSets.setIndex))
    : [];

  return db.transaction(async (tx) => {
    let folderId: string | null = opts?.folderId ?? null;
    if (!folderId && opts?.folderName?.trim()) {
      const trimmed = opts.folderName.trim();
      const [existingFolder] = await tx
        .select({ id: routineFolders.id })
        .from(routineFolders)
        .where(and(eq(routineFolders.userId, userId), eq(routineFolders.name, trimmed)))
        .limit(1);
      if (existingFolder) {
        folderId = existingFolder.id;
      } else {
        const [newFolder] = await tx
          .insert(routineFolders)
          .values({ userId, name: trimmed, sortOrder: 0 })
          .returning({ id: routineFolders.id });
        folderId = newFolder.id;
      }
    }

    const [createdRoutine] = await tx
      .insert(routines)
      .values({
        userId,
        folderId,
        name: opts?.name?.trim() || workout.title,
        notes: workout.description,
        sortOrder: 0,
      })
      .returning();

    for (let i = 0; i < wExercises.length; i++) {
      const we = wExercises[i];
      const [insertedRe] = await tx
        .insert(routineExercises)
        .values({
          routineId: createdRoutine.id,
          exerciseId: we.exerciseId,
          orderIndex: i,
          supersetId: we.supersetId,
          restSeconds: we.restSeconds,
          notes: we.notes,
        })
        .returning();

      const sets = wSetsAll.filter((s) => s.workoutExerciseId === we.id);
      if (sets.length > 0) {
        await tx.insert(routineSets).values(
          sets.map((s, j) => ({
            routineExerciseId: insertedRe.id,
            setIndex: j,
            setType: s.setType,
            targetWeightKg: s.weightKg,
            targetReps: s.reps,
            targetDistanceKm: s.distanceKm,
            targetDurationSeconds: s.durationSeconds,
            targetRpe: s.rpe,
          }))
        );
      }
    }

    return createdRoutine;
  });
}
