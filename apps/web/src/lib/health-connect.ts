import { registerPlugin } from "@capacitor/core";
import { isNativeAndroid } from "./platform";

export interface HealthConnectDayRaw {
  date: string;
  steps?: number;
  active_calories_kcal?: number;
  total_calories_kcal?: number;
  distance_m?: number;
  sleep_minutes?: number;
  resting_hr_bpm?: number;
  avg_hr_bpm?: number;
  max_hr_bpm?: number;
  weight_kg?: number;
  body_fat_pct?: number;
}

export interface HealthConnectSession {
  id: string;
  title: string;
  kind: "run" | "walk" | "bike" | "hike" | "swim" | "other";
  start: string;
  end: string;
  duration_seconds: number;
  source: string;
  avg_hr_bpm?: number;
  max_hr_bpm?: number;
  min_hr_bpm?: number;
  active_calories_kcal?: number;
  distance_m?: number;
}

interface HealthConnectPluginInterface {
  isAvailable(): Promise<{ available: boolean; status: string }>;
  checkPermissions(): Promise<{
    granted: boolean;
    anyGranted?: boolean;
    permissions: string[];
    totalRequired: number;
  }>;
  requestPermissions(): Promise<{
    granted: boolean;
    anyGranted?: boolean;
    permissions: string[];
    totalRequired: number;
  }>;
  openHealthConnectSettings(): Promise<void>;
  readDailySummary(opts: { days?: number }): Promise<{
    days: HealthConnectDayRaw[];
    synced_at: string;
  }>;
  readExerciseSessions(opts: { days?: number }): Promise<{ sessions: HealthConnectSession[] }>;
  writeWorkout(opts: {
    title: string;
    startTime: string;
    endTime: string;
    notes?: string | null;
    clientRecordId?: string;
    exerciseType?: "strength" | "running" | "cardio" | "other";
  }): Promise<{ written: boolean }>;
  writeNutrition(opts: {
    name: string;
    mealSlot: string;
    time?: string;
    clientRecordId?: string;
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber?: number;
    sugar?: number;
    sodiumMg?: number;
  }): Promise<{ written: boolean }>;
  writeHydration(opts: {
    amountMl: number;
    time?: string;
    clientRecordId?: string;
  }): Promise<{ written: boolean }>;
  writeWeight(opts: {
    weightKg: number;
    time?: string;
    clientRecordId?: string;
  }): Promise<{ written: boolean }>;
}

export const HealthConnectNative =
  registerPlugin<HealthConnectPluginInterface>("HealthConnect");

export interface HealthConnectPrefs {
  autoWriteWorkouts: boolean;
  autoWriteNutrition: boolean;
  autoWriteHydration: boolean;
  autoWriteWeight: boolean;
  /** Offer to turn workouts recorded by a watch / other apps into Anvil workouts */
  offerWatchWorkouts: boolean;
  lastSyncedAt: string | null;
}

const PREFS_KEY = "anvil_hc_prefs_v1";

const DEFAULT_PREFS: HealthConnectPrefs = {
  autoWriteWorkouts: false,
  autoWriteNutrition: false,
  autoWriteHydration: false,
  autoWriteWeight: false,
  offerWatchWorkouts: true,
  lastSyncedAt: null,
};

export function getHealthConnectPrefs(): HealthConnectPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<HealthConnectPrefs>) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function setHealthConnectPrefs(patch: Partial<HealthConnectPrefs>): HealthConnectPrefs {
  const next = { ...getHealthConnectPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export async function isHealthConnectAvailable() {
  if (!isNativeAndroid()) return { available: false, status: "web" };
  try {
    return await HealthConnectNative.isAvailable();
  } catch {
    return { available: false, status: "unavailable" };
  }
}

export async function checkHealthConnectPermissions() {
  if (!isNativeAndroid()) return { granted: false, anyGranted: false, permissions: [], totalRequired: 0 };
  try {
    return await HealthConnectNative.checkPermissions();
  } catch {
    return { granted: false, anyGranted: false, permissions: [], totalRequired: 0 };
  }
}

export async function maybeAutoWriteWorkout(opts: {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  notes?: string | null;
}) {
  if (!isNativeAndroid() || !getHealthConnectPrefs().autoWriteWorkouts) return;
  try {
    await HealthConnectNative.writeWorkout({
      title: opts.title,
      startTime: opts.startTime,
      endTime: opts.endTime,
      notes: opts.notes,
      clientRecordId: `anvil-workout-${opts.id}`,
      exerciseType: "strength",
    });
  } catch {
    // non-fatal best-effort write
  }
}

export async function maybeAutoWriteNutrition(opts: {
  id?: string;
  name: string;
  mealSlot: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  sodiumMg?: number;
}) {
  if (!isNativeAndroid() || !getHealthConnectPrefs().autoWriteNutrition) return;
  try {
    await HealthConnectNative.writeNutrition({
      name: opts.name,
      mealSlot: opts.mealSlot,
      clientRecordId: opts.id ? `anvil-meal-${opts.id}` : undefined,
      calories: opts.calories,
      protein: opts.protein,
      carbs: opts.carbs,
      fat: opts.fat,
      fiber: opts.fiber,
      sugar: opts.sugar,
      sodiumMg: opts.sodiumMg,
    });
  } catch {
    // non-fatal best-effort write
  }
}

export async function maybeAutoWriteHydration(amountMl: number, id?: string) {
  if (!isNativeAndroid() || !getHealthConnectPrefs().autoWriteHydration || amountMl <= 0) return;
  try {
    await HealthConnectNative.writeHydration({
      amountMl,
      clientRecordId: id ? `anvil-water-${id}` : undefined,
    });
  } catch {
    // non-fatal best-effort write
  }
}

export async function maybeAutoWriteWeight(weightKg: number, id?: string) {
  if (!isNativeAndroid() || !getHealthConnectPrefs().autoWriteWeight || weightKg <= 0) return;
  try {
    await HealthConnectNative.writeWeight({
      weightKg,
      clientRecordId: id ? `anvil-weight-${id}` : undefined,
    });
  } catch {
    // non-fatal best-effort write
  }
}
