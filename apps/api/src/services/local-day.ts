import { eq } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { users } from "../db/schema.js";

const formats = new Map<string, Intl.DateTimeFormat>();

/** The date it was in a time zone at that moment; the UTC date when the zone is unknown. */
export function localDay(at: Date, timeZone: string): string {
  let format = formats.get(timeZone);
  if (!format) {
    try {
      format = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
    } catch {
      return at.toISOString().slice(0, 10);
    }
    // Names come from clients, in any spelling
    if (formats.size >= 1000) formats.clear();
    formats.set(timeZone, format);
  }
  return format.format(at);
}

/** Today's date where the user is. */
export const localToday = (timeZone: string, now = new Date()) => localDay(now, timeZone);

/** The time zone the user's app last reported. */
export async function userTimeZone(userId: string): Promise<string> {
  const [row] = await getDb().select({ zone: users.timezone }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.zone ?? "UTC";
}

export const userToday = async (userId: string) => localToday(await userTimeZone(userId));

/** What a new workout keeps. "UTC" is also what accounts have whose app never reported a zone. */
export async function zoneForWorkout(userId: string): Promise<string | null> {
  const zone = await userTimeZone(userId);
  return zone === "UTC" ? null : zone;
}

/** The day a workout counts for: the one it was where the user trained, also after they travel on. */
export const workoutDay = (w: { startTime: Date; endTime: Date | null; timeZone: string | null }) =>
  localDay(w.endTime ?? w.startTime, w.timeZone ?? "UTC");

const DAY_MS = 86_400_000;

/** Every moment that can fall on these dates somewhere on earth. Pick the exact days with `workoutDay`. */
export function daySpan(from: string, to: string) {
  return { gte: new Date(Date.parse(`${from}T00:00:00Z`) - DAY_MS), lt: new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY_MS) };
}

/** The moment a date begins in a time zone. */
export function startOfDay(date: string, timeZone: string): Date {
  let low = Date.parse(`${date}T00:00:00Z`) - DAY_MS;
  let high = low + 2 * DAY_MS;
  while (high - low > 1000) {
    const middle = Math.floor((low + high) / 2);
    if (localDay(new Date(middle), timeZone) < date) low = middle;
    else high = middle;
  }
  return new Date(Math.floor(high / 1000) * 1000);
}
