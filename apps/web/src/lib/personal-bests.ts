import { epley1RM } from "@anvil/shared";
import type { WorkoutExercise } from "./types";

export type PrKind = "heaviest_weight" | "best_1rm" | "best_set_volume";

export interface PrHit {
  kind: PrKind;
  label: string;
  value: number; // kg (or kg·reps for volume)
}

type Stored = Partial<Record<PrKind, { value: number }>>;

const LABELS: Record<PrKind, string> = {
  heaviest_weight: "Heaviest weight",
  best_1rm: "Best 1RM",
  best_set_volume: "Best set volume",
};

/**
 * Decide whether a just-completed set beats the user's stored records AND any
 * earlier completed set in this same session. Warm-ups never count (matches
 * the server's PR engine). Returns the most meaningful hit or null.
 */
export function detectLivePr(
  sets: WorkoutExercise["sets"],
  setIndex: number,
  stored: Stored | undefined,
  fallback: { weight_kg: number | null; reps: number | null } | undefined
): PrHit | null {
  const set = sets[setIndex];
  if (!set || set.set_type === "warmup") return null;
  const weight = set.weight_kg ?? fallback?.weight_kg ?? null;
  const reps = set.reps ?? fallback?.reps ?? null;
  if (!weight || !reps || weight <= 0 || reps <= 0) return null;

  // Nothing on record yet = first-ever log, not a "record" worth celebrating.
  if (!stored || Object.keys(stored).length === 0) return null;

  let sessionWeight = 0;
  let session1rm = 0;
  let sessionVol = 0;
  sets.forEach((s, i) => {
    if (i === setIndex || !s.is_completed || s.set_type === "warmup") return;
    if (!s.weight_kg || !s.reps) return;
    sessionWeight = Math.max(sessionWeight, s.weight_kg);
    session1rm = Math.max(session1rm, epley1RM(s.weight_kg, s.reps));
    sessionVol = Math.max(sessionVol, s.weight_kg * s.reps);
  });

  const bar = (kind: PrKind, session: number) => Math.max(stored[kind]?.value ?? 0, session);
  const eps = 1e-6;

  if (weight > bar("heaviest_weight", sessionWeight) + eps) {
    return { kind: "heaviest_weight", label: LABELS.heaviest_weight, value: weight };
  }
  const oneRm = epley1RM(weight, reps);
  if (oneRm > bar("best_1rm", session1rm) + eps) {
    return { kind: "best_1rm", label: LABELS.best_1rm, value: oneRm };
  }
  const vol = weight * reps;
  if (vol > bar("best_set_volume", sessionVol) + eps) {
    return { kind: "best_set_volume", label: LABELS.best_set_volume, value: vol };
  }
  return null;
}
