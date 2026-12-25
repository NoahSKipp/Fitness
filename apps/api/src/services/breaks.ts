import { and, desc, eq, gte, isNull, or } from "drizzle-orm";
import { addDaysIsoDate } from "@anvil/shared";
import { getDb } from "../db/client.js";
import { trainingBreaks } from "../db/schema.js";

export type TrainingBreak = typeof trainingBreaks.$inferSelect;
type Range = Pick<TrainingBreak, "startDate" | "endDate">;
type Db = Pick<ReturnType<typeof getDb>, "select">;

/** Today's date where the user is; UTC when the time zone is unknown. */
export function localToday(timeZone: string, now = new Date()): string {
  const options = { year: "numeric", month: "2-digit", day: "2-digit" } as const;
  try {
    return new Intl.DateTimeFormat("en-CA", { ...options, timeZone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** The break someone is on, or has planned. There is at most one. */
export async function currentBreak(userId: string, today: string, db: Db = getDb()): Promise<TrainingBreak | null> {
  const [row] = await db
    .select()
    .from(trainingBreaks)
    .where(and(eq(trainingBreaks.userId, userId), or(isNull(trainingBreaks.endDate), gte(trainingBreaks.endDate, today))))
    .orderBy(desc(trainingBreaks.startDate))
    .limit(1);
  return row ?? null;
}

export function serializeBreak(b: TrainingBreak, today: string) {
  return {
    start_date: b.startDate,
    end_date: b.endDate,
    reason: b.reason,
    status: b.startDate > today ? ("upcoming" as const) : ("active" as const),
  };
}

/** All breaks, past ones as well: rest that was planned does not end a streak. */
export function listBreaks(userId: string): Promise<Range[]> {
  return getDb()
    .select({ startDate: trainingBreaks.startDate, endDate: trainingBreaks.endDate })
    .from(trainingBreaks)
    .where(eq(trainingBreaks.userId, userId));
}

export const onBreak = (breaks: Range[], date: string) =>
  breaks.some((b) => b.startDate <= date && (b.endDate === null || b.endDate >= date));

/** Runs of training days. Days of a break neither count nor end the run. */
export function dayStreaks(activeDays: Set<string>, today: string, breaks: Range[]) {
  const sorted = [...activeDays].sort();
  let current = 0;
  let longest = 0;
  if (sorted.length === 0) return { current, longest };
  let run = 0;
  for (let day = sorted[0]; day <= sorted[sorted.length - 1]; day = addDaysIsoDate(day, 1)) {
    if (activeDays.has(day)) longest = Math.max(longest, ++run);
    else if (!onBreak(breaks, day)) run = 0;
  }
  // Today may still be ahead
  for (let day = activeDays.has(today) ? today : addDaysIsoDate(today, -1); day >= sorted[0]; day = addDaysIsoDate(day, -1)) {
    if (activeDays.has(day)) current++;
    else if (!onBreak(breaks, day)) break;
  }
  return { current, longest };
}
