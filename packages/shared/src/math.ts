import type { WeightUnit } from "./enums.js";

const KG_TO_LB = 2.2046226218;
const CM_TO_IN = 0.3937007874;
const ML_TO_OZ = 0.0338140227;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round1(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

export function kgToLb(kg: number): number {
  return round1(kg * KG_TO_LB);
}

export function lbToKg(lb: number): number {
  return round2(lb / KG_TO_LB);
}

export function formatWeight(kg: number, unit: WeightUnit): number {
  return unit === "lb" ? kgToLb(kg) : round2(kg);
}

export function toKg(value: number, unit: WeightUnit): number {
  return unit === "lb" ? lbToKg(value) : round2(value);
}

export function cmToIn(cm: number): number {
  return round1(cm * CM_TO_IN);
}

export function inToCm(inches: number): number {
  return round2(inches / CM_TO_IN);
}

export function mlToOz(ml: number): number {
  return round1(ml * ML_TO_OZ);
}

export function ozToMl(oz: number): number {
  return Math.round(oz / ML_TO_OZ);
}

export function rpeToRir(rpe: number): number {
  return round1(Math.max(0, Math.min(4, 10 - rpe)));
}

export function rirToRpe(rir: number): number {
  return round1(Math.max(6, Math.min(10, 10 - rir)));
}

/**
 * Epley 1RM formula: weight * (1 + reps / 30).
 */
export function epley1RM(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps) || weightKg <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) return round2(weightKg);
  return round2(weightKg * (1 + reps / 30));
}

/**
 * Brzycki 1RM formula: weight * (36 / (37 - reps)).
 * Falls back to Epley for reps >= 37 to avoid division by zero/negative.
 */
export function brzycki1RM(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps) || weightKg <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) return round2(weightKg);
  if (reps >= 37) return epley1RM(weightKg, reps);
  return round2(weightKg * (36 / (37 - reps)));
}

export function computeSetVolume(
  weightKg: number | null | undefined,
  reps: number | null | undefined,
  trackingType?: string
): number {
  if (trackingType === "duration" || trackingType === "distance_duration") {
    return 0;
  }
  if (!weightKg || !reps || weightKg <= 0 || reps <= 0) return 0;
  return round2(weightKg * reps);
}

export interface PlateCount {
  plate: number;
  count: number;
}

export interface PlateCalculationResult {
  unit: WeightUnit;
  barWeight: number;
  targetWeight: number;
  perSide: PlateCount[];
  perSideTotal: number;
  achievableWeight: number;
  remainder: number;
}

export const STANDARD_PLATES: Record<WeightUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
};

export function calculatePlates(
  targetWeight: number,
  barWeight: number,
  unit: WeightUnit,
  availablePlates?: number[]
): PlateCalculationResult {
  const plates = (availablePlates ?? STANDARD_PLATES[unit]).slice().sort((a, b) => b - a);
  const safeTarget = Math.max(barWeight, Number.isFinite(targetWeight) ? targetWeight : barWeight);
  // Closest load at or under the target with the fewest plates, in steps of 0.25. Taking the
  // heaviest plate first would miss loads such as 10 + 10 when only 15s and 10s are available.
  const STEP = 0.25;
  const goal = Math.min(4000, Math.floor((safeTarget - barWeight) / 2 / STEP + 1e-6));
  const sizes = plates.filter((p) => p > 0 && Number.isInteger(p / STEP));
  const fewest = new Array<number>(goal + 1).fill(Infinity);
  const last = new Array<number>(goal + 1).fill(0);
  fewest[0] = 0;
  for (let w = 1; w <= goal; w++) {
    for (const plate of sizes) {
      const from = w - plate / STEP;
      if (from >= 0 && fewest[from] + 1 < fewest[w]) {
        fewest[w] = fewest[from] + 1;
        last[w] = plate;
      }
    }
  }
  let best = goal;
  while (best > 0 && fewest[best] === Infinity) best--;
  const counts = new Map<number, number>();
  for (let w = best; w > 0; w -= last[w] / STEP) counts.set(last[w], (counts.get(last[w]) ?? 0) + 1);
  const perSide: PlateCount[] = sizes
    .filter((plate) => counts.has(plate))
    .map((plate) => ({ plate, count: counts.get(plate) as number }));

  const perSideTotal = round2(perSide.reduce((sum, p) => sum + p.plate * p.count, 0));
  const achievableWeight = round2(barWeight + perSideTotal * 2);
  const remainder = round2(Math.max(0, safeTarget - achievableWeight));

  return {
    unit,
    barWeight,
    targetWeight: safeTarget,
    perSide,
    perSideTotal,
    achievableWeight,
    remainder,
  };
}

export function formatDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Today where this code runs. The server asks `userToday` instead: its own place does not matter. */
export function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDaysIsoDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type ActivityLevel = "sedentary" | "light" | "moderate" | "active" | "very_active";
export type NutritionGoalType = "fat_loss" | "maintenance" | "muscle_gain";
export type NutritionGoalRate = "mild" | "moderate" | "aggressive";

export interface NutritionCalculatorInput {
  sex: "male" | "female";
  age: number;
  height_cm: number;
  weight_kg: number;
  activity_level: ActivityLevel;
  goal: NutritionGoalType;
  rate?: NutritionGoalRate;
  protein_g_per_kg?: number;
  fat_pct?: number;
  training_day_kcal_delta?: number;
}

export interface ComputedDayGoal {
  day_type: "default" | "training" | "rest";
  calories_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
  sugar_g: number;
  sodium_mg: number;
  water_ml: number;
}

export interface NutritionCalculatorResult {
  bmr: number;
  tdee: number;
  target_kcal: number;
  macro_pct: {
    protein: number;
    carbs: number;
    fat: number;
  };
  default_goal: ComputedDayGoal;
  training_goal: ComputedDayGoal;
  rest_goal: ComputedDayGoal;
}

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

const RATE_DELTAS: Record<NutritionGoalType, Record<NutritionGoalRate, number>> = {
  fat_loss: { mild: -250, moderate: -500, aggressive: -750 },
  maintenance: { mild: 0, moderate: 0, aggressive: 0 },
  muscle_gain: { mild: 200, moderate: 350, aggressive: 500 },
};

function buildDayGoal(
  dayType: "default" | "training" | "rest",
  rawKcal: number,
  weightKg: number,
  proteinGPerKg: number,
  fatPct: number
): ComputedDayGoal {
  const kcal = Math.max(800, Math.round(rawKcal / 10) * 10);
  const protein_g = Math.round(weightKg * proteinGPerKg);
  const fat_g = Math.round(Math.max(weightKg * 0.6, (kcal * (fatPct / 100)) / 9));
  const carbs_g = Math.max(50, Math.round((kcal - protein_g * 4 - fat_g * 9) / 4));
  const alignedKcal = Math.round(protein_g * 4 + carbs_g * 4 + fat_g * 9);
  const fiber_g = Math.round((alignedKcal / 1000) * 14);
  const sugar_g = Math.round((alignedKcal * 0.1) / 4);
  const water_ml = Math.round((weightKg * 35) / 100) * 100;

  return {
    day_type: dayType,
    calories_kcal: alignedKcal,
    protein_g,
    carbs_g,
    fat_g,
    fiber_g,
    sugar_g,
    sodium_mg: 2300,
    water_ml: Math.max(1500, Math.min(6000, water_ml)),
  };
}

/**
 * Calculates BMR (Mifflin-St Jeor), TDEE, and daily macro targets for
 * Fat Loss, Maintenance, or Muscle Gain in both unified and split modes.
 */
export function calculateNutritionTargets(
  input: NutritionCalculatorInput
): NutritionCalculatorResult {
  const sexConst = input.sex === "male" ? 5 : -161;
  const bmr = Math.round(
    10 * input.weight_kg + 6.25 * input.height_cm - 5 * input.age + sexConst
  );
  const tdee = Math.round(bmr * (ACTIVITY_MULTIPLIERS[input.activity_level] ?? 1.55));
  const rate = input.rate ?? "moderate";
  const floorKcal = input.sex === "male" ? 1500 : 1200;
  const delta = RATE_DELTAS[input.goal][rate];
  const targetKcal = Math.max(floorKcal, Math.round((tdee + delta) / 10) * 10);

  const proteinGPerKg = Math.max(0.8, Math.min(3.5, input.protein_g_per_kg ?? 2.0));
  const fatPct = Math.max(15, Math.min(45, input.fat_pct ?? 25));
  const trainingDelta = Math.max(0, Math.min(800, input.training_day_kcal_delta ?? 200));

  const default_goal = buildDayGoal("default", targetKcal, input.weight_kg, proteinGPerKg, fatPct);
  const training_goal = buildDayGoal(
    "training",
    targetKcal + trainingDelta,
    input.weight_kg,
    proteinGPerKg,
    fatPct
  );
  const rest_goal = buildDayGoal(
    "rest",
    Math.max(floorKcal, targetKcal - Math.round(trainingDelta / 2)),
    input.weight_kg,
    proteinGPerKg,
    fatPct
  );

  const macroKcal = Math.max(1, default_goal.calories_kcal);
  const proteinPctActual = Math.round(((default_goal.protein_g * 4) / macroKcal) * 100);
  const fatPctActual = Math.round(((default_goal.fat_g * 9) / macroKcal) * 100);
  const carbsPctActual = Math.max(0, 100 - proteinPctActual - fatPctActual);

  return {
    bmr,
    tdee,
    target_kcal: default_goal.calories_kcal,
    macro_pct: {
      protein: proteinPctActual,
      carbs: carbsPctActual,
      fat: fatPctActual,
    },
    default_goal,
    training_goal,
    rest_goal,
  };
}

