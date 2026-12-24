import { useQuery, type QueryClient } from "@tanstack/react-query";
import { formatWeight, toKg, type WeightUnit } from "@anvil/shared";
import { useAuthStore } from "../stores/auth-store";
import { apiGet } from "./api";

export interface SavedLoad {
  start_weight_kg: number;
  /** Where plates go on this equipment: 0 = don't draw them, 1 = one side, 2 = both sides. */
  plate_sides: number;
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

/** Saved starting weights. Kept on the device too, so an offline workout still adds them. */
export function useExerciseLoads(): Loads {
  const userId = useAuthStore((s) => s.user?.id ?? "");
  const { data } = useQuery({
    queryKey: ["exercise-loads", userId],
    queryFn: async () => {
      const loads = (await apiGet<{ loads?: Loads }>("/api/v1/exercises/loads")).loads ?? {};
      writeCache(userId, loads);
      return loads;
    },
    enabled: userId !== "",
    initialData: () => readCache(userId),
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60_000,
  });
  return data ?? {};
}

const BARS = new Set(["barbell", "ez_bar", "trap_bar"]);
/** For bars people type the total including the bar; on everything else they type what they add. */
export const isBar = (equipment: string) => BARS.has(equipment);

export interface LoadView {
  /** Machine or bar weight in the display unit. */
  start: number;
  sides: number;
  /** True when the typed number is what you add on top of `start`. */
  adds: boolean;
  /** Stored total (kg) to the number shown in the weight field. */
  show: (totalKg: number) => number;
  /** Number typed in the weight field to the stored total (kg). */
  toTotalKg: (typed: number) => number;
}

export function loadView(saved: SavedLoad | undefined, equipment: string, unit: WeightUnit): LoadView {
  const bar = isBar(equipment);
  const startKg = saved?.start_weight_kg ?? (equipment === "barbell" ? toKg(unit === "lb" ? 45 : 20, unit) : 0);
  const offset = !bar && saved ? startKg : 0;
  return {
    start: formatWeight(startKg, unit),
    sides: bar ? (startKg > 0 ? 2 : 0) : saved?.plate_sides ?? 0,
    adds: offset > 0,
    show: (kg) => formatWeight(Math.max(0, kg - offset), unit),
    toTotalKg: (typed) => Math.round((toKg(typed, unit) + offset) * 1000) / 1000,
  };
}
