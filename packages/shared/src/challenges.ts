import type { TrackingType } from "./enums.js";

/** What a challenge can count. `per` says what a score is in; weights are always kg. */
export const CHALLENGE_METRICS = {
  workouts: { label: "Most workouts", per: "count", exercises: "optional" },
  active_days: { label: "Most active days", per: "count", exercises: "optional" },
  streak: { label: "Longest streak of days", per: "count", exercises: "optional" },
  duration: { label: "Most time training", per: "seconds", exercises: "none" },
  volume: { label: "Most volume lifted", per: "kg", exercises: "optional" },
  sets: { label: "Most sets", per: "count", exercises: "optional" },
  reps: { label: "Most reps", per: "count", exercises: "optional" },
  distance: { label: "Longest distance", per: "km", exercises: "optional" },
  exercise_time: { label: "Most time on an exercise", per: "seconds", exercises: "required" },
  heaviest: { label: "Heaviest weight", per: "kg", exercises: "required" },
  one_rm: { label: "Highest 1 rep max", per: "kg", exercises: "required" },
  one_rm_gain: { label: "Biggest 1 rep max increase", per: "kg", exercises: "required" },
  one_rm_gain_pct: { label: "Biggest 1 rep max increase in %", per: "percent", exercises: "required" },
} as const satisfies Record<
  string,
  { label: string; per: "count" | "seconds" | "kg" | "km" | "percent"; exercises: "none" | "optional" | "required" }
>;
export type ChallengeMetric = keyof typeof CHALLENGE_METRICS;
export const CHALLENGE_METRIC_IDS = Object.keys(CHALLENGE_METRICS) as [ChallengeMetric, ...ChallengeMetric[]];
export const MAX_CHALLENGE_EXERCISES = 20;

/** Whether an exercise records what this kind of challenge counts. */
export function challengeAccepts(metric: ChallengeMetric, tracking: TrackingType): boolean {
  const timed = tracking === "duration" || tracking === "distance_duration";
  switch (metric) {
    case "distance":
      return tracking === "distance_duration";
    case "exercise_time":
      return timed;
    case "volume":
    case "reps":
      return !timed;
    case "heaviest":
    case "one_rm":
    case "one_rm_gain":
    case "one_rm_gain_pct":
      // With assistance, more weight means less strength
      return !timed && tracking !== "assisted_bodyweight";
    default:
      return true;
  }
}
