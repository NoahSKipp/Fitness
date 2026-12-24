import { useQuery, type QueryClient } from "@tanstack/react-query";
import { formatWeight, toKg, type WeightUnit } from "@anvil/shared";
import { useAuthStore } from "../stores/auth-store";
import { apiGet } from "./api";

export interface SavedLoad {
  start_weight_kg: number;
}
type Loads = Record<string, SavedLoad>;

const cacheKey = (userId: string) => `anvil-exercise-loads-${userId}`;

function readCache(userId: string): Loads | undefined {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(userId)) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

function writeCache(userId: string, loads: Loads) {
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(loads));
  } catch {
    // storage full: the server copy still works
  }
}

/** Puts a just-saved starting weight into the cache (null removes it). */
export function rememberLoad(client: QueryClient, exerciseId: string, load: SavedLoad | null) {
  const userId = useAuthStore.getState().user?.id ?? "";
  const next = { ...(client.getQueryData<Loads>(["exercise-loads", userId]) ?? readCache(userId)) };
  if (load) next[exerciseId] = load;
  else delete next[exerciseId];
  client.setQueryData(["exercise-loads", userId], next);
  writeCache(userId, next);
}

/** Fetches the saved starting weights and keeps a copy on the device. */
async function fetchLoads(userId: string): Promise<Loads> {
  const loads = (await apiGet<{ loads?: Loads }>("/api/v1/exercises/loads")).loads ?? {};
  writeCache(userId, loads);
  return loads;
}

/** Starting weight of an exercise in kg from the copy on the device, for code outside React. */
export function savedStartWeightKg(exerciseId: string): number {
  return readCache(useAuthStore.getState().user?.id ?? "")?.[exerciseId]?.start_weight_kg ?? 0;
}

/** Makes sure the copy on the device is current; keeps the old one when offline. */
export async function refreshSavedLoads(): Promise<void> {
  const userId = useAuthStore.getState().user?.id;
  if (userId) await fetchLoads(userId).catch(() => {});
}

/** Saved starting weights. Kept on the device too, so an offline workout still adds them. */
export function useExerciseLoads(): Loads {
  const userId = useAuthStore((s) => s.user?.id ?? "");
  const { data } = useQuery({
    queryKey: ["exercise-loads", userId],
    queryFn: () => fetchLoads(userId),
    enabled: userId !== "",
    initialData: () => readCache(userId),
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60_000,
  });
  return data ?? {};
}

export interface LoadView {
  /** What the machine or bar weighs, in the display unit. */
  start: number;
  /** True when the typed number is what you add on top of `start`. */
  adds: boolean;
  /** Stored total (kg) to the number shown in the weight field. */
  show: (totalKg: number) => number;
  /** Number typed in the weight field to the stored total (kg). */
  toTotalKg: (typed: number) => number;
}

export function loadView(saved: SavedLoad | undefined, unit: WeightUnit): LoadView {
  const offset = saved?.start_weight_kg ?? 0;
  return {
    start: formatWeight(offset, unit),
    adds: offset > 0,
    show: (kg) => formatWeight(Math.max(0, kg - offset), unit),
    toTotalKg: (typed) => Math.round((toKg(typed, unit) + offset) * 1000) / 1000,
  };
}
