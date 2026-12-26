import { and, eq, gte, lt, ne } from "drizzle-orm";
import { addDaysIsoDate, epley1RM, round1 } from "@anvil/shared";
import { getDb } from "../db/client.js";
import {
  exercises,
  notifications,
  nutritionLogs,
  personalRecords,
  waterLogs,
  workoutExercises,
  workoutSets,
  workouts,
} from "../db/schema.js";
import { listBreaks, onBreak } from "./breaks.js";

/** With fewer workouts there is nothing worth looking back on. */
export const MIN_WORKOUTS = 3;

/** The year that can be looked back on right now, from 15 December to the end of January. */
export function reviewSeason(now = new Date()): number | null {
  const month = now.getUTCMonth();
  if (month === 11 && now.getUTCDate() >= 15) return now.getUTCFullYear();
  if (month === 0) return now.getUTCFullYear() - 1;
  return null;
}

function localClock(timeZone: string) {
  const options = { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" } as const;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-CA", { ...options, timeZone });
  } catch {
    format = new Intl.DateTimeFormat("en-CA", { ...options, timeZone: "UTC" });
  }
  return (at: Date) => {
    const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, year: Number(p.year), hour: Number(p.hour) };
  };
}

/** All finished workouts with their local date, oldest first. */
async function finishedWorkouts(userId: string, timeZone: string) {
  const clocks = new Map<string, ReturnType<typeof localClock>>();
  const clockOf = (zone: string) => {
    if (!clocks.has(zone)) clocks.set(zone, localClock(zone));
    return clocks.get(zone)!;
  };
  const rows = await getDb()
    .select({
      id: workouts.id,
      title: workouts.title,
      start: workouts.startTime,
      timeZone: workouts.timeZone,
      seconds: workouts.durationSeconds,
      volumeKg: workouts.totalVolumeKg,
      kcal: workouts.activeCaloriesKcal,
    })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), eq(workouts.status, "completed")))
    .orderBy(workouts.startTime);
  return rows.map((w) => ({ ...w, ...clockOf(w.timeZone ?? timeZone)(w.start) }));
}

function countYears(list: Array<{ year: number }>) {
  const counts = new Map<number, number>();
  for (const w of list) counts.set(w.year, (counts.get(w.year) ?? 0) + 1);
  return [...counts].map(([year, n]) => ({ year, workouts: n }));
}

export async function reviewYears(userId: string, timeZone: string) {
  return countYears(await finishedWorkouts(userId, timeZone));
}

const DAY_MS = 86_400_000;
const dayNumber = (isoDate: string) => Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS;
/** 0 = Monday. Day 0 of the epoch was a Thursday. */
const weekday = (isoDate: string) => (((dayNumber(isoDate) + 3) % 7) + 7) % 7;

/** Longest run of calendar weeks (Monday to Sunday) with at least one workout. Weeks with time off are skipped. */
export function longestWeekStreak(dates: string[], breaks: Parameters<typeof onBreak>[0] = []): number {
  const rested = (week: number) => {
    const monday = new Date((week * 7 - 3) * DAY_MS).toISOString().slice(0, 10);
    return Array.from({ length: 7 }, (_, i) => addDaysIsoDate(monday, i)).some((d) => onBreak(breaks, d));
  };
  const weeks = [...new Set(dates.map((d) => Math.floor((dayNumber(d) + 3) / 7)))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  weeks.forEach((w, i) => {
    let before = w - 1;
    while (i > 0 && before > weeks[i - 1] && rested(before)) before--;
    run = i > 0 && before === weeks[i - 1] ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

export async function buildYearReview(userId: string, year: number, timeZone: string) {
  const db = getDb();
  const all = await finishedWorkouts(userId, timeZone);
  const mine = all.filter((w) => w.year === year);
  if (mine.length < MIN_WORKOUTS) return null;
  const ids = new Set(mine.map((w) => w.id));
  const workoutById = new Map(mine.map((w) => [w.id, w]));
  // A day of slack on both sides: the exact year was decided by local time above
  const from = new Date(Date.UTC(year, 0, 1) - DAY_MS);
  const to = new Date(Date.UTC(year + 1, 0, 1) + DAY_MS);
  const inRange = and(eq(workouts.userId, userId), gte(workouts.startTime, from), lt(workouts.startTime, to));

  const [setRows, recordRows, foodRows, waterRows] = await Promise.all([
    db
      .select({
        workoutId: workoutExercises.workoutId,
        exerciseId: exercises.id,
        name: exercises.name,
        muscle: exercises.primaryMuscle,
        tracking: exercises.trackingType,
        weightKg: workoutSets.weightKg,
        reps: workoutSets.reps,
        distanceKm: workoutSets.distanceKm,
      })
      .from(workoutSets)
      .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
      .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
      .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
      .where(and(inRange, eq(workoutSets.isCompleted, true), ne(workoutSets.setType, "warmup")))
      .orderBy(workouts.startTime),
    db
      .select({ workoutId: personalRecords.workoutId })
      .from(personalRecords)
      .innerJoin(workouts, eq(personalRecords.workoutId, workouts.id))
      .where(inRange),
    db
      .select({
        date: nutritionLogs.loggedDate,
        name: nutritionLogs.name,
        kcal: nutritionLogs.caloriesKcal,
        protein: nutritionLogs.proteinG,
      })
      .from(nutritionLogs)
      .where(
        and(
          eq(nutritionLogs.userId, userId),
          gte(nutritionLogs.loggedDate, `${year}-01-01`),
          lt(nutritionLogs.loggedDate, `${year + 1}-01-01`)
        )
      ),
    db
      .select({ ml: waterLogs.amountMl })
      .from(waterLogs)
      .where(
        and(
          eq(waterLogs.userId, userId),
          gte(waterLogs.loggedDate, `${year}-01-01`),
          lt(waterLogs.loggedDate, `${year + 1}-01-01`)
        )
      ),
  ]);

  const muscles: Record<string, number> = {};
  const byExercise = new Map<
    string,
    { name: string; sets: number; workouts: Set<string>; bestKg: number; firstWorkout: string; first1rm: number; best1rm: number }
  >();
  let sets = 0;
  let reps = 0;
  let distance = 0;
  for (const s of setRows) {
    if (!ids.has(s.workoutId)) continue;
    sets++;
    reps += s.reps ?? 0;
    distance += s.distanceKm ?? 0;
    muscles[s.muscle] = (muscles[s.muscle] ?? 0) + 1;
    let e = byExercise.get(s.exerciseId);
    if (!e) {
      e = { name: s.name, sets: 0, workouts: new Set(), bestKg: 0, firstWorkout: s.workoutId, first1rm: 0, best1rm: 0 };
      byExercise.set(s.exerciseId, e);
    }
    e.sets++;
    e.workouts.add(s.workoutId);
    e.bestKg = Math.max(e.bestKg, s.weightKg ?? 0);
    // The formula is unreliable for long sets
    if (s.tracking === "weight_reps" && (s.reps ?? 0) <= 15) {
      const oneRm = epley1RM(s.weightKg ?? 0, s.reps ?? 0);
      if (s.workoutId === e.firstWorkout) e.first1rm = Math.max(e.first1rm, oneRm);
      e.best1rm = Math.max(e.best1rm, oneRm);
    }
  }

  const ranked = [...byExercise.values()].sort((a, b) => b.sets - a.sets || b.workouts.size - a.workouts.size);
  const gain = ranked
    .filter((e) => e.workouts.size >= 4 && e.first1rm > 0 && e.best1rm > e.first1rm)
    .sort((a, b) => b.best1rm - b.first1rm - (a.best1rm - a.first1rm))[0];

  const weekdays = Array<number>(7).fill(0);
  const hours = Array<number>(24).fill(0);
  for (const w of mine) {
    weekdays[weekday(w.date)]++;
    hours[w.hour]++;
  }
  const sum = (pick: (w: (typeof all)[number]) => number, list = mine) => list.reduce((n, w) => n + pick(w), 0);
  const top = (pick: (w: (typeof all)[number]) => number) => mine.reduce((a, b) => (pick(b) > pick(a) ? b : a));
  const biggest = top((w) => w.volumeKg);
  const longest = top((w) => w.seconds);
  const before = all.filter((w) => w.year === year - 1);

  const foodDays = new Set(foodRows.map((f) => f.date)).size;
  const foods = new Map<string, { name: string; times: number }>();
  for (const f of foodRows) {
    const key = f.name.trim().toLowerCase();
    const entry = foods.get(key) ?? { name: f.name.trim(), times: 0 };
    entry.times++;
    foods.set(key, entry);
  }

  return {
    year,
    years: countYears(all),
    first_workout_date: all[0].date,
    total_workouts: all.filter((w) => w.year <= year).length,
    workouts: mine.length,
    seconds: sum((w) => w.seconds),
    volume_kg: Math.round(sum((w) => w.volumeKg)),
    sets,
    reps,
    distance_km: round1(distance),
    active_kcal: sum((w) => w.kcal ?? 0),
    previous: before.length > 0 ? { workouts: before.length, volume_kg: Math.round(sum((w) => w.volumeKg, before)) } : null,
    active_days: [...new Set(mine.map((w) => w.date))],
    longest_week_streak: longestWeekStreak(mine.map((w) => w.date), await listBreaks(userId)),
    weekdays,
    hours,
    exercise_count: byExercise.size,
    exercises: ranked
      .slice(0, 5)
      .map((e) => ({ name: e.name, sets: e.sets, workouts: e.workouts.size, best_kg: e.bestKg })),
    muscles,
    records: recordRows.filter((r) => ids.has(r.workoutId)).length,
    best_gain: gain ? { name: gain.name, from_kg: round1(gain.first1rm), to_kg: round1(gain.best1rm) } : null,
    biggest: { title: biggest.title, date: biggest.date, volume_kg: Math.round(biggest.volumeKg) },
    longest: { title: longest.title, date: longest.date, seconds: longest.seconds },
    nutrition:
      foodDays > 0
        ? {
            days: foodDays,
            avg_kcal: Math.round(foodRows.reduce((n, f) => n + f.kcal, 0) / foodDays),
            avg_protein_g: Math.round(foodRows.reduce((n, f) => n + f.protein, 0) / foodDays),
            water_l: Math.round(waterRows.reduce((n, w) => n + w.ml, 0) / 1000),
            foods: [...foods.values()].sort((a, b) => b.times - a.times).slice(0, 3),
          }
        : null,
  };
}

/** Puts "your year is ready" into the inbox, once per year, when its season has begun. */
export async function announceYearReview(userId: string, now = new Date()): Promise<void> {
  const year = reviewSeason(now);
  if (year === null) return;
  const db = getDb();
  const [known] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.year, year)))
    .limit(1);
  if (known) return;
  const done = await db
    .select({ id: workouts.id })
    .from(workouts)
    .where(
      and(
        eq(workouts.userId, userId),
        eq(workouts.status, "completed"),
        gte(workouts.startTime, new Date(Date.UTC(year, 0, 1))),
        lt(workouts.startTime, new Date(Date.UTC(year + 1, 0, 1)))
      )
    )
    .limit(MIN_WORKOUTS);
  if (done.length < MIN_WORKOUTS) return;
  await db.insert(notifications).values({ userId, actorId: userId, type: "year_review", year }).onConflictDoNothing();
}
