import {
  CHALLENGE_METRICS,
  addDaysIsoDate,
  formatWeight,
  todayIsoDate,
  toKg,
  type ChallengeMetric,
  type WeightUnit,
} from "@anvil/shared";
import type { Challenge, ChallengeStanding, ChallengeSummary } from "./types";

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

type Per = (typeof CHALLENGE_METRICS)[ChallengeMetric]["per"];

/** What a newer server may send that this app doesn't know counts as a plain number. */
const perOf = (metric: string): Per => CHALLENGE_METRICS[metric as ChallengeMetric]?.per ?? "count";
export const metricLabel = (metric: string) => CHALLENGE_METRICS[metric as ChallengeMetric]?.label ?? "Challenge";

const ONE: Record<string, [string, string]> = {
  workouts: ["workout", "workouts"],
  active_days: ["day", "days"],
  streak: ["day", "days"],
  sets: ["set", "sets"],
  reps: ["rep", "reps"],
};
const number = (n: number, digits = 0) => n.toLocaleString(undefined, { maximumFractionDigits: digits });

function time(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return `${Math.round(seconds)} s`;
  return minutes < 60 ? `${minutes} min` : `${number(Math.floor(minutes / 60))} h ${minutes % 60} min`;
}

/** A score as people read it, with its unit. */
export function scoreText(metric: string, score: number, unit: WeightUnit): string {
  switch (perOf(metric)) {
    case "kg":
      return `${number(formatWeight(score, unit), metric === "volume" ? 0 : 1)} ${unit}`;
    case "km":
      return `${number(score, 2)} km`;
    case "seconds":
      return time(score);
    case "percent":
      return `${number(score, 1)}%`;
    default: {
      const word = ONE[metric];
      return word ? `${number(score)} ${word[score === 1 ? 0 : 1]}` : number(score);
    }
  }
}

/** What a goal is typed in, and how it is stored. */
export function goalInput(metric: ChallengeMetric, unit: WeightUnit): { unit: string; store: (n: number) => number } {
  switch (perOf(metric)) {
    case "kg":
      return { unit, store: (n) => toKg(n, unit) };
    case "km":
      return { unit: "km", store: (n) => n };
    case "percent":
      return { unit: "%", store: (n) => n };
    case "seconds":
      return metric === "duration" ? { unit: "hours", store: (n) => n * 3600 } : { unit: "minutes", store: (n) => n * 60 };
    default:
      return { unit: ONE[metric]?.[1] ?? "", store: (n) => n };
  }
}

const plural = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Where a challenge is in time: a short text, and how much of it is over from 0 to 1. */
export function challengeTime(c: Pick<ChallengeSummary, "start_date" | "end_date">, today = todayIsoDate()): { text: string; done: number } {
  if (today < c.start_date) {
    const wait = daysBetween(today, c.start_date);
    return { text: wait === 1 ? "Starts tomorrow" : `Starts in ${plural(wait)}`, done: 0 };
  }
  const left = daysBetween(today, c.end_date);
  if (left < 0) return { text: left === -1 ? "Ended yesterday" : `Ended ${plural(-left)} ago`, done: 1 };
  const total = daysBetween(c.start_date, c.end_date) + 1;
  return { text: left === 0 ? "Last day" : `${plural(left)} left`, done: (total - left - 1) / total };
}

/** One line on how it stands for the user, or null when there is nobody to compare with. */
export function raceText(c: Challenge, me: string, unit: WeightUnit): string | null {
  const mine = c.standings.find((s) => s.user_id === me);
  if (!mine || c.standings.length < 2 || c.status === "upcoming") return null;
  const others = c.standings.filter((s) => s.user_id !== me);
  const ahead = others.filter((s) => s.score > mine.score).at(-1);
  const gap = (other: ChallengeStanding) => scoreText(c.metric, Math.abs(other.score - mine.score), unit);
  if (ahead) return `${gap(ahead)} behind ${ahead.display_name}`;
  const next = others[0];
  if (next.score === mine.score) return mine.score > 0 ? `Level with ${next.display_name}` : "Nobody has scored yet";
  return `${gap(next)} ahead of ${next.display_name}`;
}

export const daysFrom = (start: string, days: number) => addDaysIsoDate(start, days - 1);

export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
}

/** What counts, in a few words. */
export function exercisesText(c: Pick<ChallengeSummary, "exercises">): string | null {
  if (c.exercises.length === 0) return null;
  const [first, second, ...rest] = c.exercises.map((e) => e.name);
  if (!second) return first;
  return rest.length === 0 ? `${first} and ${second}` : `${first}, ${second} and ${rest.length} more`;
}
