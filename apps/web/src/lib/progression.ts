/**
 * Progressive-overload engine.
 *
 * Method (all steps are deterministic and explained back to the user):
 *  1. Every working set is converted to an estimated one-rep max using the Epley relation on
 *     *reps to failure*: e1RM = w * (1 + (reps + RIR) / 30). RIR comes from the logged RPE
 *     (RIR = 10 - RPE, Zourdos et al. 2016 RIR-based RPE scale) and defaults to 2 when no RPE was
 *     logged. Counting reps in reserve stops an easy 8 from looking weaker than a grinding 8.
 *  2. Double progression (Helms et al., "The Muscle & Strength Pyramids"): work inside a rep
 *     range; when every working set reaches the top of the range, add load and drop back to the
 *     lower part of the range; otherwise add reps at the same load.
 *  3. The target reps at a new load are read back from the e1RM at a target RIR of 2, so the jump
 *     is sized to the lifter's actual strength instead of a fixed percentage.
 *  4. Load jumps are ~2.5 % of the working weight (never below the smallest plate step, never
 *     above 5 %), the range recommended for intermediate lifters.
 *  5. Plateau and fatigue handling: no e1RM gain over 4 sessions flags a plateau; two sessions
 *     below the minimum reps, or a >3 % e1RM drop from the recent best, recommends a 10 % deload.
 *     Long layoffs reduce the starting load (about 5 % after 3 weeks, 10 % after 6 weeks).
 *
 * Inputs are history sessions as returned by `/exercises/:id/history` (newest first).
 */

export interface ProgressionSet {
  weight_kg: number | null;
  reps: number | null;
  rpe: number | null;
  set_type: string;
  is_completed: boolean;
}

export interface ProgressionSession {
  performed_at: string;
  sets: ProgressionSet[];
}

export type ProgressionAction = "start" | "increase" | "add_reps" | "hold" | "deload";
export type ProgressionStatus = "new" | "progressing" | "stalled" | "regressing";

export interface ProgressionSuggestion {
  action: ProgressionAction;
  status: ProgressionStatus;
  /** Suggested load in the display unit (kg or lb), already rounded to a loadable step. */
  weight: number;
  weight_kg: number;
  reps: number;
  rep_range: { min: number; max: number };
  e1rm: number | null;
  /** e1RM change vs. the average of the three sessions before the latest, in percent. */
  trend_pct: number | null;
  confidence: "low" | "medium" | "high";
  reasons: string[];
}

const DEFAULT_RIR = 2;
const TARGET_RIR = 2;
const LB_PER_KG = 2.2046226218;

export function e1rmFromSet(weight: number, reps: number, rpe: number | null): number {
  const rir = rpe === null ? DEFAULT_RIR : Math.max(0, Math.min(5, 10 - rpe));
  return weight * (1 + (reps + rir) / 30);
}

/** Reps expected at `weight` for a given e1RM and reps-in-reserve. */
export function repsAtWeight(e1rm: number, weight: number, rir = TARGET_RIR): number {
  if (weight <= 0) return 0;
  return Math.max(1, Math.round(30 * (e1rm / weight - 1) - rir));
}

export function roundToStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

const ISOLATION_MUSCLES = new Set(["biceps", "triceps", "calves", "forearms", "abs", "obliques", "traps", "adductors", "abductors"]);

export function defaultRepRange(primaryMuscle: string, equipment: string): { min: number; max: number } {
  if (ISOLATION_MUSCLES.has(primaryMuscle) || equipment === "cable") return { min: 10, max: 15 };
  if (equipment === "barbell" || equipment === "smith_machine") return { min: 5, max: 8 };
  return { min: 6, max: 10 };
}

/** Smallest practical load step in the display unit. */
export function defaultStep(equipment: string, unit: "kg" | "lb"): number {
  if (unit === "lb") return equipment === "dumbbell" || equipment === "bodyweight" ? 2.5 : 5;
  if (equipment === "dumbbell") return 2;
  if (equipment === "bodyweight") return 1.25;
  return 2.5;
}

interface SessionSummary {
  date: number;
  working: Array<{ w: number; reps: number; rpe: number | null }>;
  e1rm: number;
}

function summarise(sessions: ProgressionSession[], toUnit: (kg: number) => number): SessionSummary[] {
  const out: SessionSummary[] = [];
  for (const s of sessions) {
    const working = s.sets
      .filter((x) => x.is_completed && x.set_type !== "warmup" && x.weight_kg !== null && x.weight_kg > 0 && (x.reps ?? 0) > 0)
      .map((x) => ({ w: toUnit(x.weight_kg as number), reps: x.reps as number, rpe: x.rpe }));
    if (working.length === 0) continue;
    const e1rm = Math.max(...working.map((x) => e1rmFromSet(x.w, x.reps, x.rpe)));
    out.push({ date: new Date(s.performed_at).getTime(), working, e1rm });
  }
  return out;
}

export function suggestProgression(opts: {
  sessions: ProgressionSession[];
  unit: "kg" | "lb";
  repRange: { min: number; max: number };
  step: number;
  /** Fixed weight of the machine; steps are counted from here, so the suggestion can be loaded. */
  base?: number;
  now?: number;
}): ProgressionSuggestion | null {
  const { unit, repRange, step } = opts;
  const base = opts.base ?? 0;
  const snap = (w: number) => base + Math.max(0, roundToStep(w - base, step));
  const toUnit = (kg: number) => (unit === "lb" ? kg * LB_PER_KG : kg);
  const toKg = (v: number) => (unit === "lb" ? v / LB_PER_KG : v);
  const hist = summarise(opts.sessions, toUnit); // newest first
  if (hist.length === 0) return null;

  const last = hist[0];
  const reasons: string[] = [];
  const now = opts.now ?? Date.now();

  // ---- trend / status -------------------------------------------------------------------
  const prev = hist.slice(1, 4).map((h) => h.e1rm);
  const trendPct = prev.length ? ((last.e1rm - prev.reduce((a, b) => a + b, 0) / prev.length) / (prev.reduce((a, b) => a + b, 0) / prev.length)) * 100 : null;
  const recent = hist.slice(0, 4);
  const earlierBest = hist.slice(4).length ? Math.max(...hist.slice(4).map((h) => h.e1rm)) : null;
  const bestRecent = Math.max(...recent.map((h) => h.e1rm));
  let status: ProgressionStatus = "new";
  if (hist.length >= 2) {
    const recentBestBefore = Math.max(...hist.slice(1, 5).map((h) => h.e1rm));
    if (last.e1rm < recentBestBefore * 0.97) status = "regressing";
    else if (hist.length >= 4 && earlierBest !== null && bestRecent <= earlierBest * 1.005) status = "stalled";
    else if (hist.length >= 4 && Math.max(...hist.slice(0, 2).map((h) => h.e1rm)) <= Math.max(...hist.slice(2, 4).map((h) => h.e1rm)) * 1.005 && last.e1rm <= recentBestBefore * 1.005) status = "stalled";
    else status = "progressing";
  }

  // ---- last-session analysis -------------------------------------------------------------
  const topW = Math.max(...last.working.map((x) => x.w));
  const atTop = last.working.filter((x) => x.w >= topW * 0.97);
  const minReps = Math.min(...atTop.map((x) => x.reps));
  const allHitTop = atTop.every((x) => x.reps >= repRange.max);
  const rpes = atTop.map((x) => x.rpe).filter((r): r is number => r !== null);
  const avgRpe = rpes.length ? rpes.reduce((a, b) => a + b, 0) / rpes.length : null;
  const grinding = avgRpe !== null && avgRpe >= 9.5;
  const missed = atTop.some((x) => x.reps < repRange.min);

  const prevSession = hist[1];
  const prevMissed =
    prevSession !== undefined &&
    prevSession.working.filter((x) => x.w >= Math.max(...prevSession.working.map((y) => y.w)) * 0.97).some((x) => x.reps < repRange.min);

  const jump = Math.max(step, Math.min(roundToStep(topW * 0.025, step) || step, roundToStep(topW * 0.05, step) || step));

  let action: ProgressionAction;
  let weight = topW;
  let reps: number;

  const daysSince = (now - last.date) / 86_400_000;

  if (status === "regressing" || (missed && prevMissed)) {
    action = "deload";
    weight = Math.max(step, snap(topW * 0.9));
    reps = Math.min(repRange.max, Math.max(repRange.min, repsAtWeight(last.e1rm, weight)));
    reasons.push(
      missed && prevMissed
        ? `You were below ${repRange.min} reps in two sessions in a row at ${fmt(topW)}.`
        : `Estimated 1RM dropped more than 3 % below your recent best.`
    );
    reasons.push("A short 10 % deload lets fatigue clear; rebuild with the usual rep progression from here.");
  } else if (allHitTop && !grinding) {
    action = "increase";
    weight = topW + jump;
    reps = Math.min(repRange.max, Math.max(repRange.min, repsAtWeight(last.e1rm, weight)));
    reasons.push(`Every working set reached ${repRange.max} reps at ${fmt(topW)}${avgRpe !== null ? ` (avg RPE ${avgRpe.toFixed(1)})` : ""}.`);
    reasons.push(`Add ${fmt(jump)} (~${Math.round((jump / topW) * 1000) / 10} %) and aim for about ${reps} reps; your estimated 1RM of ${fmt(last.e1rm)} predicts that at 2 reps in reserve.`);
  } else if (missed) {
    action = "hold";
    reps = repRange.min;
    reasons.push(`Some sets fell below ${repRange.min} reps at ${fmt(topW)}.`);
    reasons.push("Repeat the same load and aim for the bottom of the range on every set before changing anything.");
  } else {
    action = "add_reps";
    reps = Math.min(repRange.max, minReps + 1);
    reasons.push(`Your weakest set at ${fmt(topW)} was ${minReps} reps; the range is ${repRange.min}-${repRange.max}.`);
    reasons.push(`Stay at ${fmt(topW)} and add a rep per set until every set reaches ${repRange.max}, then add load.`);
    if (grinding) reasons.push("Last session felt maximal (RPE 9.5+), so hold the load rather than jumping.");
  }

  if (status === "stalled" && action !== "deload") {
    reasons.push("No estimated-1RM gain in your last four sessions: check sleep and calories, and if the next session stalls too, take a 10 % deload.");
  }

  if (daysSince > 21 && action !== "deload") {
    const factor = daysSince > 42 ? 0.9 : 0.95;
    weight = Math.max(step, snap(weight * factor));
    reasons.unshift(`It has been ${Math.round(daysSince)} days since you trained this, so the start load is reduced ${Math.round((1 - factor) * 100)} %.`);
    reps = Math.min(repRange.max, Math.max(repRange.min, repsAtWeight(last.e1rm, weight)));
  }

  weight = snap(weight);
  const rpeCount = hist.slice(0, 3).filter((h) => h.working.some((x) => x.rpe !== null)).length;
  const confidence: ProgressionSuggestion["confidence"] = hist.length >= 3 && rpeCount >= 2 ? "high" : hist.length >= 2 ? "medium" : "low";
  if (rpes.length === 0) reasons.push("No RPE was logged, so 2 reps in reserve is assumed; logging RPE sharpens these suggestions.");

  return {
    action,
    status,
    weight: Math.round(weight * 100) / 100,
    weight_kg: Math.round(toKg(weight) * 1000) / 1000,
    reps,
    rep_range: repRange,
    e1rm: Math.round(last.e1rm * 10) / 10,
    trend_pct: trendPct === null ? null : Math.round(trendPct * 10) / 10,
    confidence,
    reasons,
  };

  function fmt(v: number): string {
    return `${Math.round(v * 10) / 10} ${unit}`;
  }
}
