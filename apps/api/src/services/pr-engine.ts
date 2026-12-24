import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { computeSetVolume, epley1RM, type PrRecordType } from "@anvil/shared";
import type { Database } from "../db/client.js";
import { exercises, personalRecords, workoutExercises, workoutSets, workouts } from "../db/schema.js";

export interface DetectedPr {
  id: string;
  exercise_id: string;
  exercise_name: string;
  workout_id: string;
  workout_set_id: string | null;
  record_type: PrRecordType;
  value: number;
  previous_value: number | null;
  achieved_at: string;
}

export interface PrCandidate {
  recordType: PrRecordType;
  value: number;
  previousValue: number | null;
  setId: string | null;
}

export interface ExerciseSetSnapshot {
  id: string;
  setType: string;
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
  trackingType: string;
}

/**
 * Pure PR comparison helper used by both DB engine and unit tests.
 * Warmup sets and incomplete sets are excluded from PR calculations.
 */
export function computeExercisePrCandidates(
  sets: ExerciseSetSnapshot[],
  historicalMax: Record<PrRecordType, number | null>
): PrCandidate[] {
  const eligible = sets.filter(
    (s) =>
      s.isCompleted &&
      s.setType !== "warmup" &&
      s.trackingType !== "duration" &&
      s.trackingType !== "distance_duration"
  );
  if (eligible.length === 0) return [];

  let bestWeight: { value: number; setId: string } | null = null;
  let best1rm: { value: number; setId: string } | null = null;
  let bestSetVol: { value: number; setId: string } | null = null;
  let sessionVolume = 0;

  for (const s of eligible) {
    const w = s.weightKg !== null ? Number(s.weightKg) : 0;
    const r = s.reps ?? 0;
    if (w > 0 && r > 0) {
      if (!bestWeight || w > bestWeight.value) {
        bestWeight = { value: w, setId: s.id };
      }
      const est1rm = epley1RM(w, r);
      if (est1rm > 0 && (!best1rm || est1rm > best1rm.value)) {
        best1rm = { value: est1rm, setId: s.id };
      }
      const vol = computeSetVolume(w, r, s.trackingType);
      if (vol > 0) {
        sessionVolume += vol;
        if (!bestSetVol || vol > bestSetVol.value) {
          bestSetVol = { value: vol, setId: s.id };
        }
      }
    }
  }

  sessionVolume = Math.round(sessionVolume * 100) / 100;
  const candidates: PrCandidate[] = [];

  if (bestWeight && (historicalMax.heaviest_weight === null || bestWeight.value > historicalMax.heaviest_weight)) {
    candidates.push({
      recordType: "heaviest_weight",
      value: bestWeight.value,
      previousValue: historicalMax.heaviest_weight,
      setId: bestWeight.setId,
    });
  }
  if (best1rm && (historicalMax.best_1rm === null || best1rm.value > historicalMax.best_1rm)) {
    candidates.push({
      recordType: "best_1rm",
      value: best1rm.value,
      previousValue: historicalMax.best_1rm,
      setId: best1rm.setId,
    });
  }
  if (bestSetVol && (historicalMax.best_set_volume === null || bestSetVol.value > historicalMax.best_set_volume)) {
    candidates.push({
      recordType: "best_set_volume",
      value: bestSetVol.value,
      previousValue: historicalMax.best_set_volume,
      setId: bestSetVol.setId,
    });
  }
  if (
    sessionVolume > 0 &&
    (historicalMax.best_session_volume === null || sessionVolume > historicalMax.best_session_volume)
  ) {
    candidates.push({
      recordType: "best_session_volume",
      value: sessionVolume,
      previousValue: historicalMax.best_session_volume,
      setId: null,
    });
  }

  return candidates;
}

export async function detectAndSavePersonalRecords(
  db: Database,
  userId: string,
  workoutId: string,
  achievedAt: Date
): Promise<DetectedPr[]> {
  const weRows = await db
    .select({
      weId: workoutExercises.id,
      exerciseId: workoutExercises.exerciseId,
      exerciseName: exercises.name,
      trackingType: exercises.trackingType,
    })
    .from(workoutExercises)
    .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
    .where(eq(workoutExercises.workoutId, workoutId));

  if (weRows.length === 0) return [];

  const weIds = weRows.map((r) => r.weId);
  const currentSets = await db
    .select()
    .from(workoutSets)
    .where(inArray(workoutSets.workoutExerciseId, weIds));

  const exerciseMeta = new Map<string, { name: string; trackingType: string }>();
  const currentByExercise = new Map<string, ExerciseSetSnapshot[]>();

  for (const row of weRows) {
    exerciseMeta.set(row.exerciseId, { name: row.exerciseName, trackingType: row.trackingType });
    const list = currentByExercise.get(row.exerciseId) ?? [];
    for (const s of currentSets) {
      if (s.workoutExerciseId === row.weId) {
        list.push({
          id: s.id,
          setType: s.setType,
          weightKg: s.weightKg !== null ? Number(s.weightKg) : null,
          reps: s.reps,
          isCompleted: s.isCompleted,
          trackingType: row.trackingType,
        });
      }
    }
    currentByExercise.set(row.exerciseId, list);
  }

  const exerciseIds = Array.from(currentByExercise.keys());
  if (exerciseIds.length === 0) return [];

  const historicalRows = await db
    .select({
      exerciseId: workoutExercises.exerciseId,
      workoutId: workouts.id,
      setType: workoutSets.setType,
      weightKg: workoutSets.weightKg,
      reps: workoutSets.reps,
      isCompleted: workoutSets.isCompleted,
      trackingType: exercises.trackingType,
    })
    .from(workouts)
    .innerJoin(workoutExercises, eq(workoutExercises.workoutId, workouts.id))
    .innerJoin(workoutSets, eq(workoutSets.workoutExerciseId, workoutExercises.id))
    .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
    .where(
      and(
        eq(workouts.userId, userId),
        eq(workouts.status, "completed"),
        ne(workouts.id, workoutId),
        inArray(workoutExercises.exerciseId, exerciseIds),
        eq(workoutSets.isCompleted, true),
        ne(workoutSets.setType, "warmup")
      )
    );

  const existingPrRows = await db
    .select()
    .from(personalRecords)
    .where(
      and(
        eq(personalRecords.userId, userId),
        ne(personalRecords.workoutId, workoutId),
        inArray(personalRecords.exerciseId, exerciseIds)
      )
    );

  const histByExercise = new Map<string, Record<PrRecordType, number | null>>();
  const sessionTotals = new Map<string, Map<string, number>>();

  const ensureHist = (exId: string) => {
    let rec = histByExercise.get(exId);
    if (!rec) {
      rec = {
        heaviest_weight: null,
        best_1rm: null,
        best_set_volume: null,
        best_session_volume: null,
      };
      histByExercise.set(exId, rec);
    }
    return rec;
  };

  for (const h of historicalRows) {
    if (h.trackingType === "duration" || h.trackingType === "distance_duration") continue;
    const w = h.weightKg !== null ? Number(h.weightKg) : 0;
    const r = h.reps ?? 0;
    if (w <= 0 || r <= 0) continue;

    const rec = ensureHist(h.exerciseId);
    if (rec.heaviest_weight === null || w > rec.heaviest_weight) rec.heaviest_weight = w;
    const est = epley1RM(w, r);
    if (rec.best_1rm === null || est > rec.best_1rm) rec.best_1rm = est;
    const vol = computeSetVolume(w, r, h.trackingType);
    if (rec.best_set_volume === null || vol > rec.best_set_volume) rec.best_set_volume = vol;

    let perWorkout = sessionTotals.get(h.exerciseId);
    if (!perWorkout) {
      perWorkout = new Map();
      sessionTotals.set(h.exerciseId, perWorkout);
    }
    perWorkout.set(h.workoutId, (perWorkout.get(h.workoutId) ?? 0) + vol);
  }

  for (const [exId, perWorkout] of sessionTotals.entries()) {
    const rec = ensureHist(exId);
    for (const total of perWorkout.values()) {
      const rounded = Math.round(total * 100) / 100;
      if (rec.best_session_volume === null || rounded > rec.best_session_volume) {
        rec.best_session_volume = rounded;
      }
    }
  }

  for (const pr of existingPrRows) {
    const rec = ensureHist(pr.exerciseId);
    const rt = pr.recordType as PrRecordType;
    if (rec[rt] === null || pr.value > (rec[rt] ?? 0)) {
      rec[rt] = pr.value;
    }
  }

  const inserted: DetectedPr[] = [];
  for (const [exId, sets] of currentByExercise.entries()) {
    const hist = ensureHist(exId);
    const candidates = computeExercisePrCandidates(sets, hist);
    const meta = exerciseMeta.get(exId)!;
    for (const c of candidates) {
      const [row] = await db
        .insert(personalRecords)
        .values({
          userId,
          exerciseId: exId,
          workoutId,
          workoutSetId: c.setId,
          recordType: c.recordType,
          value: c.value,
          previousValue: c.previousValue,
          achievedAt,
        })
        .returning();
      inserted.push({
        id: row.id,
        exercise_id: row.exerciseId,
        exercise_name: meta.name,
        workout_id: row.workoutId,
        workout_set_id: row.workoutSetId,
        record_type: row.recordType,
        value: row.value,
        previous_value: row.previousValue,
        achieved_at: row.achievedAt.toISOString(),
      });
    }
  }

  return inserted;
}

/** Volume and estimated 1RM stored with a logged set. */
export function calcSetMetrics(
  weightKg: number | null | undefined,
  reps: number | null | undefined,
  setType: string,
  isCompleted: boolean,
  trackingType: string
) {
  const vol = computeSetVolume(weightKg, reps, trackingType);
  const est =
    isCompleted &&
    setType !== "warmup" &&
    weightKg &&
    reps &&
    trackingType !== "duration" &&
    trackingType !== "distance_duration"
      ? epley1RM(weightKg, reps)
      : null;
  return {
    setVolumeKg: vol > 0 ? vol : null,
    estimated1rmKg: est && est > 0 ? est : null,
  };
}

/**
 * Replays all completed workouts chronologically (start_time ASC) for the given exercises
 * to rebuild accurate historical PR records after bulk CSV imports or workout deletions.
 */
export async function recalculatePersonalRecordsForExercises(
  db: Database,
  userId: string,
  exerciseIds: string[]
): Promise<number> {
  const uniqueIds = Array.from(new Set(exerciseIds));
  if (uniqueIds.length === 0) return 0;

  await db
    .delete(personalRecords)
    .where(and(eq(personalRecords.userId, userId), inArray(personalRecords.exerciseId, uniqueIds)));

  const rows = await db
    .select({
      workoutId: workouts.id,
      startTime: workouts.startTime,
      endTime: workouts.endTime,
      exerciseId: workoutExercises.exerciseId,
      trackingType: exercises.trackingType,
      setId: workoutSets.id,
      setType: workoutSets.setType,
      weightKg: workoutSets.weightKg,
      reps: workoutSets.reps,
      isCompleted: workoutSets.isCompleted,
    })
    .from(workouts)
    .innerJoin(workoutExercises, eq(workoutExercises.workoutId, workouts.id))
    .innerJoin(workoutSets, eq(workoutSets.workoutExerciseId, workoutExercises.id))
    .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
    .where(
      and(
        eq(workouts.userId, userId),
        eq(workouts.status, "completed"),
        inArray(workoutExercises.exerciseId, uniqueIds),
        eq(workoutSets.isCompleted, true),
        ne(workoutSets.setType, "warmup")
      )
    )
    .orderBy(asc(workouts.startTime), asc(workoutSets.setIndex));

  if (rows.length === 0) return 0;

  // Group by (exerciseId, workoutId) preserving chronological order of startTime
  interface WorkoutExerciseBucket {
    exerciseId: string;
    workoutId: string;
    achievedAt: Date;
    sets: ExerciseSetSnapshot[];
  }
  const byExercise = new Map<string, Map<string, WorkoutExerciseBucket>>();

  for (const r of rows) {
    let wMap = byExercise.get(r.exerciseId);
    if (!wMap) {
      wMap = new Map();
      byExercise.set(r.exerciseId, wMap);
    }
    let bucket = wMap.get(r.workoutId);
    if (!bucket) {
      bucket = {
        exerciseId: r.exerciseId,
        workoutId: r.workoutId,
        achievedAt: r.endTime ?? r.startTime,
        sets: [],
      };
      wMap.set(r.workoutId, bucket);
    }
    bucket.sets.push({
      id: r.setId,
      setType: r.setType,
      weightKg: r.weightKg !== null ? Number(r.weightKg) : null,
      reps: r.reps,
      isCompleted: r.isCompleted,
      trackingType: r.trackingType,
    });
  }

  const inserts: (typeof personalRecords.$inferInsert)[] = [];
  for (const [exerciseId, wMap] of byExercise.entries()) {
    const runningMax: Record<PrRecordType, number | null> = {
      heaviest_weight: null,
      best_1rm: null,
      best_set_volume: null,
      best_session_volume: null,
    };

    for (const bucket of wMap.values()) {
      const candidates = computeExercisePrCandidates(bucket.sets, runningMax);
      for (const c of candidates) {
        inserts.push({
          userId,
          exerciseId,
          workoutId: bucket.workoutId,
          workoutSetId: c.setId,
          recordType: c.recordType,
          value: c.value,
          previousValue: c.previousValue,
          achievedAt: bucket.achievedAt,
        });
        runningMax[c.recordType] = c.value;
      }
    }
  }

  if (inserts.length > 0) {
    const CHUNK = 200;
    for (let i = 0; i < inserts.length; i += CHUNK) {
      await db.insert(personalRecords).values(inserts.slice(i, i + CHUNK));
    }
  }

  return inserts.length;
}
