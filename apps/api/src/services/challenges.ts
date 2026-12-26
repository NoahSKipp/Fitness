import { and, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { addDaysIsoDate, CHALLENGE_METRICS, type ChallengeMetric } from "@anvil/shared";
import { getDb } from "../db/client.js";
import { challengeMembers, challenges, friendships, notifications, users, workoutExercises, workouts, workoutSets } from "../db/schema.js";
import { daySpan, localToday, workoutDay } from "./local-day.js";
import { getBlockedPeerIds } from "./moderation.js";

export type Challenge = typeof challenges.$inferSelect;
type Best = Map<string, number>;

function longestRun(days: Set<string>): number {
  let best = 0;
  for (const day of days) {
    if (days.has(addDaysIsoDate(day, -1))) continue;
    let run = 1;
    for (let next = addDaysIsoDate(day, 1); days.has(next); next = addDaysIsoDate(next, 1)) run++;
    best = Math.max(best, run);
  }
  return best;
}

const raise = (map: Best, key: string, value: number) => map.set(key, Math.max(map.get(key) ?? 0, value));

/** Everyone's score. Weights are in kg, times in seconds, distances in km. */
async function scores(challenge: Challenge, ids: string[]): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (ids.length === 0) return result;
  const db = getDb();
  const metric = challenge.metric as ChallengeMetric;
  const chosen = challenge.exerciseIds;
  const span = daySpan(challenge.startDate, challenge.endDate);
  const done = and(inArray(workouts.userId, ids), eq(workouts.status, "completed"));
  const near = await db
    .select({
      id: workouts.id,
      userId: workouts.userId,
      volume: workouts.totalVolumeKg,
      sets: workouts.totalSets,
      seconds: workouts.durationSeconds,
      startTime: workouts.startTime,
      endTime: workouts.endTime,
      timeZone: workouts.timeZone,
    })
    .from(workouts)
    .where(and(done, gte(workouts.startTime, span.gte), lt(workouts.startTime, span.lt)))
    .orderBy(workouts.startTime);
  const list = near.map((w) => ({ ...w, day: workoutDay(w) }));
  const counts = (w: { day: string }) => w.day >= challenge.startDate && w.day <= challenge.endDate;

  // What was done in each workout, exercise by exercise
  const needsSets = chosen.length > 0 || metric === "reps" || metric === "distance";
  const working = sql`${workoutSets.setType} <> 'warmup'`;
  const onlyChosen = chosen.length > 0 ? inArray(workoutExercises.exerciseId, chosen) : undefined;
  const parts =
    needsSets && list.length > 0
      ? await db
          .select({
            workoutId: workoutExercises.workoutId,
            exerciseId: workoutExercises.exerciseId,
            sets: sql<number>`count(*)::int`,
            reps: sql<number>`coalesce(sum(${workoutSets.reps}) filter (where ${working}), 0)::int`,
            volume: sql<number>`coalesce(sum(${workoutSets.setVolumeKg}) filter (where ${working}), 0)::float8`,
            distance: sql<number>`coalesce(sum(${workoutSets.distanceKm}) filter (where ${working}), 0)::float8`,
            seconds: sql<number>`coalesce(sum(${workoutSets.durationSeconds}) filter (where ${working}), 0)::int`,
            heaviest: sql<number>`coalesce(max(${workoutSets.weightKg}) filter (where ${working} and ${workoutSets.reps} > 0), 0)::float8`,
            oneRm: sql<number>`coalesce(max(${workoutSets.estimated1rmKg}) filter (where ${working}), 0)::float8`,
          })
          .from(workoutSets)
          .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
          .where(and(inArray(workoutExercises.workoutId, list.map((w) => w.id)), eq(workoutSets.isCompleted, true), onlyChosen))
          .groupBy(workoutExercises.workoutId, workoutExercises.exerciseId)
      : [];
  const partsOf = new Map<string, typeof parts>();
  for (const p of parts) partsOf.set(p.workoutId, [...(partsOf.get(p.workoutId) ?? []), p]);

  if (metric === "heaviest" || metric === "one_rm" || metric === "one_rm_gain" || metric === "one_rm_gain_pct") {
    const gain = metric === "one_rm_gain" || metric === "one_rm_gain_pct";
    const best: Best = new Map();
    const before: Best = new Map();
    if (gain) {
      const rows = await db
        .select({ userId: workouts.userId, exerciseId: workoutExercises.exerciseId, oneRm: sql<number>`coalesce(max(${workoutSets.estimated1rmKg}), 0)::float8` })
        .from(workoutSets)
        .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
        .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
        .where(and(done, lt(workouts.startTime, span.gte), eq(workoutSets.isCompleted, true), ne(workoutSets.setType, "warmup"), onlyChosen))
        .groupBy(workouts.userId, workoutExercises.exerciseId);
      for (const r of rows) if (r.oneRm > 0) raise(before, `${r.userId}:${r.exerciseId}`, r.oneRm);
    }
    // Oldest first, so whoever is new to an exercise starts from their first workout with it
    for (const w of list) {
      for (const p of partsOf.get(w.id) ?? []) {
        const key = `${w.userId}:${p.exerciseId}`;
        const value = metric === "heaviest" ? p.heaviest : p.oneRm;
        if (value <= 0 || w.day > challenge.endDate) continue;
        if (gain && (w.day < challenge.startDate || !before.has(key))) raise(before, key, value);
        if (counts(w)) raise(best, key, value);
      }
    }
    for (const id of ids) {
      let sum = 0;
      let base = 0;
      for (const exercise of chosen) {
        const key = `${id}:${exercise}`;
        const top = best.get(key);
        if (top === undefined) continue;
        const from = gain ? before.get(key) ?? top : 0;
        sum += Math.max(0, top - from);
        base += from;
      }
      const score = metric === "one_rm_gain_pct" ? (base > 0 ? (sum / base) * 100 : 0) : sum;
      result.set(id, Math.round(score * 10) / 10);
    }
    return result;
  }

  const days = new Map<string, Set<string>>();
  for (const w of list) {
    const own = partsOf.get(w.id) ?? [];
    if (!counts(w) || (chosen.length > 0 && own.length === 0)) continue;
    const total = (field: "sets" | "reps" | "volume" | "distance" | "seconds") => own.reduce((n, p) => n + p[field], 0);
    days.set(w.userId, (days.get(w.userId) ?? new Set()).add(w.day));
    const value =
      metric === "workouts"
        ? 1
        : metric === "duration"
          ? w.seconds
          : metric === "exercise_time"
            ? total("seconds")
            : metric === "volume" || metric === "sets"
              ? needsSets
                ? total(metric)
                : w[metric]
              : metric === "reps" || metric === "distance"
                ? total(metric)
                : 0;
    result.set(w.userId, (result.get(w.userId) ?? 0) + value);
  }
  for (const [id, trained] of days) {
    if (metric === "active_days") result.set(id, trained.size);
    if (metric === "streak") result.set(id, longestRun(trained));
  }
  const whole = CHALLENGE_METRICS[metric].per !== "km";
  for (const [id, value] of result) result.set(id, whole ? Math.round(value) : Math.round(value * 100) / 100);
  return result;
}

/** Everyone taking part, best first. The same score shares a place. */
export async function standings(challenge: Challenge) {
  const members = await getDb()
    .select({ user_id: users.id, display_name: users.displayName, username: users.username, avatar_url: users.avatarUrl })
    .from(challengeMembers)
    .innerJoin(users, eq(users.id, challengeMembers.userId))
    .where(and(eq(challengeMembers.challengeId, challenge.id), isNull(users.suspendedAt)))
    .orderBy(challengeMembers.joinedAt);
  const score = await scores(challenge, members.map((m) => m.user_id));
  const sorted = members.map((m) => ({ ...m, score: score.get(m.user_id) ?? 0 })).sort((a, b) => b.score - a.score);
  let rank = 0;
  return sorted.map((m, i) => {
    if (i === 0 || m.score !== sorted[i - 1].score) rank = i + 1;
    return { ...m, rank };
  });
}

/** People who follow each other, without anyone blocked or suspended. */
export async function mutualFriendIds(userId: string): Promise<Set<string>> {
  const accepted = eq(friendships.status, "accepted");
  const [following, followers, blocked] = await Promise.all([
    getDb().select({ id: friendships.addresseeId }).from(friendships).where(and(accepted, eq(friendships.requesterId, userId))),
    getDb().select({ id: friendships.requesterId }).from(friendships).where(and(accepted, eq(friendships.addresseeId, userId))),
    getBlockedPeerIds(userId),
  ]);
  const back = new Set(followers.map((f) => f.id));
  for (const id of blocked) back.delete(id);
  return new Set(following.map((f) => f.id).filter((id) => back.has(id)));
}

/** Tells someone how a finished challenge went for them, once, when its last day is over everywhere on earth. */
export async function announceChallengeResults(userId: string, now = new Date()): Promise<void> {
  const db = getDb();
  const over = await db
    .select({ challenge: challenges })
    .from(challengeMembers)
    .innerJoin(challenges, eq(challenges.id, challengeMembers.challengeId))
    .where(and(eq(challengeMembers.userId, userId), isNull(challengeMembers.resultAt), lt(challenges.endDate, localToday("Etc/GMT+12", now))));
  for (const { challenge } of over) {
    const board = await standings(challenge);
    const me = board.find((m) => m.user_id === userId);
    await db.transaction(async (tx) => {
      const claimed = await tx
        .update(challengeMembers)
        .set({ resultAt: now })
        .where(and(eq(challengeMembers.challengeId, challenge.id), eq(challengeMembers.userId, userId), isNull(challengeMembers.resultAt)))
        .returning({ id: challengeMembers.userId });
      // Nothing to tell without a rival or a score
      if (claimed.length === 0 || !me || me.score <= 0 || board.length < 2) return;
      await tx.insert(notifications).values({ userId, actorId: userId, type: "challenge_result", challengeId: challenge.id, place: me.rank });
    });
  }
}
