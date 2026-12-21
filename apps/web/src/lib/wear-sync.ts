import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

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
  currentExerciseIndex: number;
  currentSetIndex: number;
  restTimerEndsAt: number | null;
  restTimerTotalSeconds: number | null;
  exercises: Array<{
    name: string;
    primaryMuscle: string;
    trackingType: string;
    restSeconds: number;
    sets: Array<{
      setIndex: number;
      setType: string;
      weightKg: number | null;
      reps: number | null;
      isCompleted: boolean;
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

export interface WearLatestHeartRateResponse {
  deviceName: string | null;
  activeCaloriesKcal: number;
  latestBpm: number | null;
  samples: WearHeartRateSample[];
}

interface WearSyncPluginInterface {
  getConnectedNodes(): Promise<{ nodes: WearNode[] }>;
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
  } catch {
    // ignore listener failures on devices without Play Services Wearable
  }
  return () => {
    for (const h of handles) {
      void h.remove();
    }
  };
}
