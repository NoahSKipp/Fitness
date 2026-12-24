import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { apiGet } from "./api";
import { refreshSavedLoads, savedStartWeightKg } from "./exercise-load";
import type { Routine, RoutineFolder, Workout } from "./types";

export interface WearNode {
  id: string;
  displayName: string;
  isNearby: boolean;
  hasAnvilApp?: boolean;
}

export interface WearHeartRateSample {
  timestamp: string;
  bpm: number;
}

export interface WearActiveWorkoutPayload {
  workoutId: string;
  title: string;
  startTime: string;
  weightUnit?: "kg" | "lb";
  currentExerciseIndex: number;
  currentSetIndex: number;
  restTimerEndsAt: number | null;
  restTimerTotalSeconds: number | null;
  exercises: Array<{
    name: string;
    primaryMuscle: string;
    trackingType: string;
    restSeconds: number;
    /** Machine or bar weight; weights are totals, the watch shows what is added on top. */
    startWeightKg?: number;
    sets: Array<{
      setIndex: number;
      setType: string;
      weightKg: number | null;
      reps: number | null;
      previousWeightKg?: number | null;
      previousReps?: number | null;
      isCompleted: boolean;
    }>;
  }>;
}

export interface WearRoutinesCatalogPayload {
  syncedAt: string;
  weightUnit: "kg" | "lb";
  weeklyWorkoutsDone: number;
  weeklyWorkoutsGoal: number;
  folders: Array<{
    id: string;
    name: string;
    sortOrder: number;
  }>;
  routines: Array<{
    id: string;
    folderId: string | null;
    name: string;
    exercises: Array<{
      name: string;
      primaryMuscle: string;
      trackingType: string;
      restSeconds: number;
      startWeightKg?: number;
      sets: Array<{
        setIndex: number;
        setType: string;
        weightKg: number | null;
        reps: number | null;
      }>;
    }>;
  }>;
}

export interface WearSetCompletedEvent {
  workoutId: string;
  exerciseIndex: number;
  setIndex: number;
  weightKg?: number | null;
  reps?: number | null;
  completed?: boolean;
}

export interface WearRestActionEvent {
  action: "add15" | "sub15" | "skip";
}

export interface WearHeartRateEvent {
  bpm: number;
  timestamp: string;
  activeCaloriesKcal?: number;
  deviceName?: string;
}

export interface WearStartWorkoutEvent {
  routineId?: string | null;
  title?: string | null;
}

export interface WearFinishWorkoutEvent {
  workoutId?: string;
}

export interface WearDiscardWorkoutEvent {
  workoutId?: string;
}

export interface WearLatestHeartRateResponse {
  deviceName: string | null;
  activeCaloriesKcal: number;
  latestBpm: number | null;
  samples: WearHeartRateSample[];
}

interface WearSyncPluginInterface {
  getConnectedNodes(): Promise<{ nodes: WearNode[] }>;
  pushRoutinesCatalog(payload: { json: string }): Promise<{ ok: boolean; nodeCount: number }>;
  pushActiveWorkout(payload: { json: string }): Promise<{ ok: boolean; nodeCount: number }>;
  notifyWorkoutFinished(payload: { workoutId: string }): Promise<{ ok: boolean }>;
  getLatestHeartRate(): Promise<WearLatestHeartRateResponse>;
  clearHeartRateSession(): Promise<{ ok: boolean }>;
  addListener(
    eventName: "wearSetCompleted",
    listenerFunc: (data: WearSetCompletedEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wearRestAction",
    listenerFunc: (data: WearRestActionEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wearHeartRate",
    listenerFunc: (data: WearHeartRateEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wearRequestSync",
    listenerFunc: () => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wearStartWorkout",
    listenerFunc: (data: WearStartWorkoutEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wearFinishWorkout",
    listenerFunc: (data: WearFinishWorkoutEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wearDiscardWorkout",
    listenerFunc: (data: WearDiscardWorkoutEvent) => void
  ): Promise<PluginListenerHandle>;
}

const WearSync = registerPlugin<WearSyncPluginInterface>("WearSync");

export function isWearSyncSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function getConnectedWearNodes(): Promise<WearNode[]> {
  if (!isWearSyncSupported()) return [];
  try {
    const res = await WearSync.getConnectedNodes();
    return Array.isArray(res?.nodes) ? res.nodes : [];
  } catch {
    return [];
  }
}

export async function pushRoutinesCatalogToWear(
  payload: WearRoutinesCatalogPayload
): Promise<number> {
  if (!isWearSyncSupported()) return 0;
  try {
    const res = await WearSync.pushRoutinesCatalog({ json: JSON.stringify(payload) });
    return res?.nodeCount ?? 0;
  } catch {
    return 0;
  }
}

function currentWeekBoundsIso(): { from: string; to: string } {
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 1=Mon...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { from: fmt(monday), to: fmt(sunday) };
}

export async function syncRoutinesCatalogToWear(weightUnit: "kg" | "lb" = "kg"): Promise<number> {
  if (!isWearSyncSupported()) return 0;
  try {
    const { from, to } = currentWeekBoundsIso();
    const [foldersRes, routinesRes, workoutsRes] = await Promise.all([
      apiGet<{ folders: RoutineFolder[] }>("/api/v1/routine-folders"),
      apiGet<{ routines: Routine[] }>("/api/v1/routines"),
      apiGet<{ workouts: Workout[] }>(`/api/v1/workouts?from=${from}&to=${to}&limit=30`).catch(() => ({
        workouts: [] as Workout[],
      })),
      refreshSavedLoads(),
    ]);

    const folders = (foldersRes.folders ?? [])
      .filter((f) => !f.is_archived)
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((f) => ({
        id: f.id,
        name: f.name,
        sortOrder: f.sort_order,
      }));

    const routines = (routinesRes.routines ?? [])
      .filter((r) => !r.is_archived)
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((r) => ({
        id: r.id,
        folderId: r.folder_id ?? null,
        name: r.name,
        exercises: (r.exercises ?? []).map((ex) => ({
          name: ex.exercise_name,
          primaryMuscle: ex.primary_muscle,
          trackingType: ex.tracking_type,
          restSeconds: ex.rest_seconds ?? 90,
          startWeightKg: ex.tracking_type === "weight_reps" ? savedStartWeightKg(ex.exercise_id) : 0,
          sets: (ex.sets ?? []).map((s, j) => ({
            setIndex: s.set_index ?? j,
            setType: s.set_type ?? "normal",
            weightKg: s.target_weight_kg ?? null,
            reps: s.target_reps ?? null,
          })),
        })),
      }));

    return await pushRoutinesCatalogToWear({
      syncedAt: new Date().toISOString(),
      weightUnit,
      weeklyWorkoutsDone: workoutsRes.workouts?.length ?? 0,
      weeklyWorkoutsGoal: 3,
      folders,
      routines,
    });
  } catch {
    return 0;
  }
}

export async function pushActiveWorkoutToWear(payload: WearActiveWorkoutPayload): Promise<number> {
  if (!isWearSyncSupported()) return 0;
  try {
    const res = await WearSync.pushActiveWorkout({ json: JSON.stringify(payload) });
    return res?.nodeCount ?? 0;
  } catch {
    return 0;
  }
}

export async function notifyWearWorkoutFinished(workoutId: string): Promise<void> {
  if (!isWearSyncSupported()) return;
  try {
    await WearSync.notifyWorkoutFinished({ workoutId });
  } catch {
    // non-fatal
  }
}

export async function getLatestWearHeartRate(): Promise<WearLatestHeartRateResponse | null> {
  if (!isWearSyncSupported()) return null;
  try {
    return await WearSync.getLatestHeartRate();
  } catch {
    return null;
  }
}

export async function clearWearHeartRateSession(): Promise<void> {
  if (!isWearSyncSupported()) return;
  try {
    await WearSync.clearHeartRateSession();
  } catch {
    // non-fatal
  }
}

export async function subscribeWearEvents(handlers: {
  onSetCompleted?: (ev: WearSetCompletedEvent) => void;
  onRestAction?: (ev: WearRestActionEvent) => void;
  onHeartRate?: (ev: WearHeartRateEvent) => void;
  onRequestSync?: () => void;
  onStartWorkout?: (ev: WearStartWorkoutEvent) => void;
  onFinishWorkout?: (ev: WearFinishWorkoutEvent) => void;
  onDiscardWorkout?: (ev: WearDiscardWorkoutEvent) => void;
}): Promise<() => void> {
  if (!isWearSyncSupported()) return () => {};
  const handles: PluginListenerHandle[] = [];
  try {
    if (handlers.onSetCompleted) {
      handles.push(await WearSync.addListener("wearSetCompleted", handlers.onSetCompleted));
    }
    if (handlers.onRestAction) {
      handles.push(await WearSync.addListener("wearRestAction", handlers.onRestAction));
    }
    if (handlers.onHeartRate) {
      handles.push(await WearSync.addListener("wearHeartRate", handlers.onHeartRate));
    }
    if (handlers.onRequestSync) {
      handles.push(await WearSync.addListener("wearRequestSync", handlers.onRequestSync));
    }
    if (handlers.onStartWorkout) {
      handles.push(await WearSync.addListener("wearStartWorkout", handlers.onStartWorkout));
    }
    if (handlers.onFinishWorkout) {
      handles.push(await WearSync.addListener("wearFinishWorkout", handlers.onFinishWorkout));
    }
    if (handlers.onDiscardWorkout) {
      handles.push(await WearSync.addListener("wearDiscardWorkout", handlers.onDiscardWorkout));
    }
  } catch {
    // ignore listener failures on devices without Play Services Wearable
  }
  return () => {
    for (const h of handles) {
      void h.remove();
    }
  };
}
