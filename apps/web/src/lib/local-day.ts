import { useEffect, useState } from "react";
import { todayIsoDate } from "@anvil/shared";
import type { Workout } from "./types";

export const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

/** Runs when the app comes back to the front, and every minute while it is open. */
export function onAppActive(run: () => void): () => void {
  const check = () => {
    if (document.visibilityState === "visible") run();
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("anvilAppResume", check);
  const id = window.setInterval(check, 60_000);
  return () => {
    document.removeEventListener("visibilitychange", check);
    window.removeEventListener("anvilAppResume", check);
    window.clearInterval(id);
  };
}

/** Today's date, also after midnight or a flight. */
export function useToday(): string {
  const [today, setToday] = useState(() => todayIsoDate());
  useEffect(() => onAppActive(() => setToday(todayIsoDate())), []);
  return today;
}

type Timed = Pick<Workout, "start_time" | "end_time" | "time_zone">;

/** A workout's time, as the clock showed it where it took place. */
export function workoutTime(at: string, w: Timed, options: Intl.DateTimeFormatOptions = {}, locale?: string): string {
  try {
    return new Date(at).toLocaleString(locale, { ...options, timeZone: w.time_zone ?? undefined });
  } catch {
    return new Date(at).toLocaleString(locale, options);
  }
}

/** The date a workout started on, as YYYY-MM-DD. */
export const workoutStartDay = (w: Timed) =>
  workoutTime(w.start_time, w, { year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA");
