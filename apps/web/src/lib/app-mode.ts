import type { AppMode } from "@anvil/shared";
import { useAuthStore } from "../stores/auth-store";

export type { AppMode };

export const APP_MODES: Array<{ id: AppMode; title: string; blurb: string }> = [
  { id: "full", title: "Training + Nutrition", blurb: "Log workouts and track calories and macros." },
  { id: "workout", title: "Training only", blurb: "Workout logger, routines, PRs and progress." },
  { id: "nutrition", title: "Nutrition only", blurb: "Calories, macros, water and body weight." },
];

export interface ModeFlags {
  mode: AppMode;
  workouts: boolean;
  nutrition: boolean;
}

export function modeFlags(mode: AppMode | undefined | null): ModeFlags {
  const m: AppMode = mode === "workout" || mode === "nutrition" ? mode : "full";
  return { mode: m, workouts: m !== "nutrition", nutrition: m !== "workout" };
}

export function useModeFlags(): ModeFlags {
  const serverMode = useAuthStore((s) => s.user?.app_mode);
  let local: AppMode | null = null;
  try {
    local = serverMode ? null : (localStorage.getItem("anvil_app_mode") as AppMode | null);
  } catch {
    local = null;
  }
  return modeFlags(serverMode ?? local);
}

/** Dashboard widgets that only make sense for one half of the app. */
export const WORKOUT_ONLY_WIDGETS = new Set([
  "routine_rotation",
  "quick_stats",
  "start_training",
  "recent_workouts",
  "weekly_muscle",
  "recent_prs",
  "friends_feed",
]);
export const NUTRITION_ONLY_WIDGETS = new Set(["calories_macros", "hydration"]);

export function widgetAllowed(id: string, flags: ModeFlags): boolean {
  if (!flags.workouts && WORKOUT_ONLY_WIDGETS.has(id)) return false;
  if (!flags.nutrition && NUTRITION_ONLY_WIDGETS.has(id)) return false;
  return true;
}
