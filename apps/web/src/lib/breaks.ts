import { useQuery } from "@tanstack/react-query";
import { apiGet } from "./api";

export interface TrainingBreak {
  start_date: string;
  end_date: string | null;
  reason: string | null;
  status: "active" | "upcoming";
}

export interface MyBreak {
  break: TrainingBreak | null;
  posted: boolean;
}

/** The days of a break are days where the user is, so the server needs the time zone. */
export const breakUrl = () =>
  `/api/v1/social/break?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")}`;

export function useMyBreak() {
  return useQuery({ queryKey: ["my-break"], queryFn: () => apiGet<MyBreak>(breakUrl()), staleTime: 60_000 });
}

export function breakDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  // "Jan 6" is clear enough in December
  const year = Math.abs(d.getTime() - Date.now()) < 300 * 86_400_000 ? undefined : ("numeric" as const);
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year });
}

/** "On a break until Jan 5", "On a break since Dec 20" or "Break from Jan 2 to Jan 9" */
export function breakLabel(b: TrainingBreak): string {
  if (b.status === "upcoming") return `Break from ${breakDay(b.start_date)}${b.end_date ? ` to ${breakDay(b.end_date)}` : ""}`;
  return b.end_date ? `On a break until ${breakDay(b.end_date)}` : `On a break since ${breakDay(b.start_date)}`;
}

/** Dates of a posted break, which may be long over. */
export function breakDates(b: Pick<TrainingBreak, "start_date" | "end_date">): string {
  if (!b.end_date) return `From ${breakDay(b.start_date)}, no end date yet`;
  return b.end_date === b.start_date ? breakDay(b.start_date) : `${breakDay(b.start_date)} to ${breakDay(b.end_date)}`;
}
