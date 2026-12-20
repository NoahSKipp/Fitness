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
  let remainingPerSide = (safeTarget - barWeight) / 2;
  const perSide: PlateCount[] = [];

  for (const plate of plates) {
    if (plate <= 0) continue;
    const count = Math.floor((remainingPerSide + 1e-6) / plate);
    if (count > 0) {
      perSide.push({ plate, count });
      remainingPerSide = Math.max(0, remainingPerSide - count * plate);
    }
  }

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

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIsoDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
