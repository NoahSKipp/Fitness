import type { QueryClient } from "@tanstack/react-query";
import { apiPost } from "./api";
import { isNativeApp } from "./platform";
import {
  HealthConnectNative,
  checkHealthConnectPermissions,
  getHealthConnectPrefs,
  setHealthConnectPrefs,
} from "./health-connect";

export interface HealthSyncResult {
  synced_days: number;
  synced_weights: number;
  synced_at: string;
}

let inFlight: Promise<HealthSyncResult> | null = null;

/** Read the last `lookback` days from Health Connect or Apple Health and push them to the server. */
export function syncHealthConnect(qc: QueryClient, lookback = 7): Promise<HealthSyncResult> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const raw = await HealthConnectNative.readDailySummary({ days: lookback });
    const days = raw.days.map((d) => ({
      date: d.date,
      steps: d.steps ?? 0,
      active_calories_kcal: d.active_calories_kcal ?? 0,
      total_calories_kcal: d.total_calories_kcal ?? 0,
      sleep_minutes: d.sleep_minutes ?? 0,
      resting_heart_rate_bpm: d.resting_hr_bpm ?? null,
      avg_heart_rate_bpm: d.avg_hr_bpm ?? null,
      max_heart_rate_bpm: d.max_hr_bpm ?? null,
      distance_meters: d.distance_m ?? 0,
      source: "health_connect",
    }));
    const weights = raw.days
      .filter((d) => typeof d.weight_kg === "number" && d.weight_kg > 0)
      .map((d) => ({ date: d.date, weight_kg: d.weight_kg!, body_fat_pct: d.body_fat_pct ?? null }));
    const res = await apiPost<HealthSyncResult>("/api/v1/health-connect/sync", { days, weights });
    setHealthConnectPrefs({ lastSyncedAt: res.synced_at });
    qc.invalidateQueries({ queryKey: ["health-connect"] });
    qc.invalidateQueries({ queryKey: ["body-metrics"] });
    return res;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

export const AUTO_SYNC_MIN_INTERVAL_MS = 3 * 60 * 1000;
export const AUTO_SYNC_PERIOD_MS = 10 * 60 * 1000;

/**
 * Quiet background sync: only in the apps, only when permissions were granted, and at most
 * once per AUTO_SYNC_MIN_INTERVAL_MS unless `force` is set. Never throws or toasts.
 */
export async function autoSyncHealth(qc: QueryClient, force = false): Promise<boolean> {
  if (!isNativeApp()) return false;
  const last = getHealthConnectPrefs().lastSyncedAt;
  if (!force && last && Date.now() - new Date(last).getTime() < AUTO_SYNC_MIN_INTERVAL_MS) return false;
  try {
    const perms = await checkHealthConnectPermissions();
    if (!perms.anyGranted) return false;
    // First sync after a long gap should catch up further back than a week-edge.
    const gapDays = last ? (Date.now() - new Date(last).getTime()) / 86_400_000 : 7;
    await syncHealthConnect(qc, gapDays > 7 ? Math.min(30, Math.ceil(gapDays) + 1) : 7);
    return true;
  } catch {
    return false;
  }
}
