/**
 * Strength rank standards. Thresholds are one-rep-max / bodyweight ratios for
 * the lowest ratio that earns each tier. Values are rounded consensus numbers
 * from public strength-standard tables (Legion, FitnessVolt, Art of Manliness,
 * Muscle & Strength) -- approximate by design, they gamify progress.
 */
export const RANK_TIERS = ["bronze", "silver", "gold", "platinum", "diamond", "champion"] as const;
export type RankTier = (typeof RANK_TIERS)[number];

export const RANK_LABELS: Record<RankTier, string> = {
  bronze: "Bronze",
  silver: "Silver",
  gold: "Gold",
  platinum: "Platinum",
  diamond: "Diamond",
  champion: "Champion",
};

export const RANK_LIFTS = ["squat", "bench", "deadlift", "ohp", "row"] as const;
export type RankLift = (typeof RANK_LIFTS)[number];

export const RANK_LIFT_LABELS: Record<RankLift, string> = {
  squat: "Squat",
  bench: "Bench Press",
  deadlift: "Deadlift",
  ohp: "Overhead Press",
  row: "Barbell Row",
};

/** Exact (lower-cased) exercise names in the seeded library that count for each lift. */
export const RANK_LIFT_EXERCISES: Record<RankLift, string[]> = {
  squat: ["barbell back squat"],
  bench: ["barbell bench press"],
  deadlift: ["conventional deadlift"],
  ohp: ["barbell overhead press"],
  row: ["barbell bent-over row"],
};

export type RankSex = "male" | "female";

const MALE: Record<RankLift, number[]> = {
  squat: [0.5, 1.0, 1.5, 1.75, 2.25, 2.75],
  bench: [0.4, 0.75, 1.1, 1.4, 1.75, 2.1],
  deadlift: [0.75, 1.25, 1.75, 2.25, 2.75, 3.25],
  ohp: [0.25, 0.5, 0.75, 0.95, 1.15, 1.4],
  row: [0.4, 0.65, 0.9, 1.2, 1.5, 1.8],
};
const FEMALE_FACTOR: Record<RankLift, number> = {
  squat: 0.75,
  bench: 0.6,
  deadlift: 0.75,
  ohp: 0.6,
  row: 0.65,
};

export function rankThresholds(lift: RankLift, sex: RankSex): number[] {
  return sex === "male" ? MALE[lift] : MALE[lift].map((r) => Math.round(r * FEMALE_FACTOR[lift] * 100) / 100);
}

export interface RankResult {
  tier: RankTier | null;
  /** 0-5 index of the tier, -1 when unranked */
  tier_index: number;
  ratio: number;
  next_tier: RankTier | null;
  /** 1RM (kg) needed for the next tier */
  next_target_kg: number | null;
  /** 0-1 progress between the current and next tier */
  progress: number;
}

export function rankFor(lift: RankLift, sex: RankSex, bodyweightKg: number, oneRepMaxKg: number): RankResult {
  const th = rankThresholds(lift, sex);
  const ratio = bodyweightKg > 0 ? oneRepMaxKg / bodyweightKg : 0;
  let idx = -1;
  for (let i = 0; i < th.length; i++) if (ratio >= th[i]) idx = i;
  const next = idx + 1 < th.length ? idx + 1 : null;
  const lo = idx >= 0 ? th[idx] : 0;
  const progress = next === null ? 1 : Math.max(0, Math.min(1, (ratio - lo) / (th[next] - lo)));
  return {
    tier: idx >= 0 ? RANK_TIERS[idx] : null,
    tier_index: idx,
    ratio: Math.round(ratio * 100) / 100,
    next_tier: next === null ? null : RANK_TIERS[next],
    next_target_kg: next === null ? null : Math.round(th[next] * bodyweightKg * 10) / 10,
    progress,
  };
}
