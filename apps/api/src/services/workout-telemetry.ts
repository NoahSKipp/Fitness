import { eq } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { users, workoutPosts } from "../db/schema.js";

export interface HeartRateSample {
  timestamp: string;
  bpm: number;
}

export interface ExerciseTimelineSegment {
  exercise_id: string;
  exercise_name: string;
  start_offset_sec: number;
  end_offset_sec: number;
  sets_count: number;
}

export function computeHeartRateSummary(
  samples: HeartRateSample[] | null | undefined,
  provided?: {
    avg?: number | null;
    max?: number | null;
    min?: number | null;
  }
) {
  const cleanSamples =
    samples && samples.length > 0
      ? samples
          .filter((s) => Number.isFinite(s.bpm) && s.bpm >= 30 && s.bpm <= 240)
          .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
      : null;

  // Downsample to at most 240 points so payloads remain fast & compact
  let storedSamples: HeartRateSample[] | null = cleanSamples;
  if (cleanSamples && cleanSamples.length > 240) {
    const step = cleanSamples.length / 240;
    const sampled: HeartRateSample[] = [];
    for (let i = 0; i < 240; i++) {
      sampled.push(cleanSamples[Math.min(cleanSamples.length - 1, Math.floor(i * step))]);
    }
    storedSamples = sampled;
  }

  if (!cleanSamples || cleanSamples.length === 0) {
    return {
      avgHeartRateBpm: provided?.avg ?? null,
      maxHeartRateBpm: provided?.max ?? null,
      minHeartRateBpm: provided?.min ?? null,
      heartRateSamples: null,
    };
  }

  let sum = 0;
  let min = cleanSamples[0].bpm;
  let max = cleanSamples[0].bpm;
  for (const s of cleanSamples) {
    sum += s.bpm;
    if (s.bpm < min) min = s.bpm;
    if (s.bpm > max) max = s.bpm;
  }

  return {
    avgHeartRateBpm: provided?.avg ?? Math.round(sum / cleanSamples.length),
    maxHeartRateBpm: provided?.max ?? Math.round(max),
    minHeartRateBpm: provided?.min ?? Math.round(min),
    heartRateSamples: storedSamples,
  };
}

export function buildExerciseTimeline(
  startTime: Date,
  durationSeconds: number,
  exList: Array<{
    exercise_id: string;
    exercise_name: string;
    sets: Array<{ is_completed: boolean; completed_at: string | null }>;
  }>
): ExerciseTimelineSegment[] {
  if (exList.length === 0) return [];
  const startMs = startTime.getTime();
  const totalSec = Math.max(60, durationSeconds || 60);

  // Gather actual set completion offsets relative to workout start
  const rawSegments: Array<{
    exercise_id: string;
    exercise_name: string;
    sets_count: number;
    minOff: number | null;
    maxOff: number | null;
  }> = exList.map((ex) => {
    const completed = ex.sets.filter((s) => s.is_completed);
    const active = completed.length > 0 ? completed : ex.sets;
    const offsets = active
      .map((s) => (s.completed_at ? Math.round((new Date(s.completed_at).getTime() - startMs) / 1000) : null))
      .filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0 && v <= totalSec + 600);
    return {
      exercise_id: ex.exercise_id,
      exercise_name: ex.exercise_name,
      sets_count: active.length,
      minOff: offsets.length > 0 ? Math.min(...offsets) : null,
      maxOff: offsets.length > 0 ? Math.max(...offsets) : null,
    };
  });

  const validBounds = rawSegments.filter((r) => r.minOff !== null && r.maxOff !== null);
  const distinctTimestamps = new Set(
    rawSegments.flatMap((r) => [r.minOff, r.maxOff]).filter((v): v is number => v !== null)
  );

  // If timestamps are missing or all identical, fall back to clean proportional sequential segments
  if (validBounds.length < rawSegments.length || distinctTimestamps.size <= 1) {
    const totalSets = Math.max(
      1,
      rawSegments.reduce((s, r) => s + Math.max(1, r.sets_count), 0)
    );
    let cursor = 0;
    return rawSegments.map((r, i) => {
      const share = (Math.max(1, r.sets_count) / totalSets) * totalSec;
      const start = Math.round(cursor);
      const end = i === rawSegments.length - 1 ? totalSec : Math.round(cursor + share);
      cursor += share;
      return {
        exercise_id: r.exercise_id,
        exercise_name: r.exercise_name,
        start_offset_sec: start,
        end_offset_sec: Math.max(start + 1, end),
        sets_count: r.sets_count,
      };
    });
  }

  return rawSegments.map((r, i) => {
    const min = Math.max(0, Math.min(totalSec, r.minOff!));
    const max = Math.max(min, Math.min(totalSec, r.maxOff!));
    const prevEnd = i === 0 ? 0 : Math.min(min, rawSegments[i - 1].maxOff ?? min);
    const start = i === 0 ? 0 : Math.max(0, Math.round((prevEnd + min) / 2));
    const end = i === rawSegments.length - 1 ? totalSec : Math.max(start + 1, Math.round(max));
    return {
      exercise_id: r.exercise_id,
      exercise_name: r.exercise_name,
      start_offset_sec: start,
      end_offset_sec: Math.min(totalSec, Math.max(start + 1, end)),
      sets_count: r.sets_count,
    };
  });
}

export async function resolveWorkoutVisibility(
  db: Database,
  userId: string,
  opts?: { visibility?: "public" | "friends" | "private"; isPrivate?: boolean }
): Promise<"public" | "friends" | "private"> {
  if (opts?.visibility) return opts.visibility;
  if (opts?.isPrivate === true) return "private";
  if (opts?.isPrivate === false) return "public";

  const [u] = await db
    .select({ isPrivate: users.isPrivate })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return u?.isPrivate ? "private" : "public";
}

export async function autoUpsertWorkoutPost(
  db: Database,
  userId: string,
  workout: {
    id: string;
    title: string;
    description: string | null;
  },
  opts?: { visibility?: "public" | "friends" | "private"; isPrivate?: boolean; photoUrl?: string | null }
): Promise<{ id: string; visibility: "public" | "friends" | "private" }> {
  const visibility = await resolveWorkoutVisibility(db, userId, opts);
  const [existing] = await db
    .select({ id: workoutPosts.id })
    .from(workoutPosts)
    .where(eq(workoutPosts.workoutId, workout.id))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(workoutPosts)
      .set({
        title: workout.title.trim(),
        caption: workout.description?.trim() || null,
        visibility,
        ...(opts?.photoUrl !== undefined ? { photoUrl: opts.photoUrl } : {}),
      })
      .where(eq(workoutPosts.id, existing.id))
      .returning({ id: workoutPosts.id, visibility: workoutPosts.visibility });
    return updated as { id: string; visibility: "public" | "friends" | "private" };
  }

  const [created] = await db
    .insert(workoutPosts)
    .values({
      userId,
      workoutId: workout.id,
      title: workout.title.trim(),
      caption: workout.description?.trim() || null,
      visibility,
      photoUrl: opts?.photoUrl ?? null,
    })
    .returning({ id: workoutPosts.id, visibility: workoutPosts.visibility });

  return created as { id: string; visibility: "public" | "friends" | "private" };
}
