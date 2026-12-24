import { registerPlugin } from "@capacitor/core";
import { formatWeight } from "@anvil/shared";
import { findCurrentSet } from "./current-set";
import { savedStartWeightKg } from "./exercise-load";
import { isNativeApp } from "./platform";
import { resolveExerciseMedia } from "./exercise-media";
import { useActiveWorkoutStore } from "../stores/active-workout-store";
import { useAuthStore } from "../stores/auth-store";

interface WorkoutNotificationPlugin {
  show(opts: {
    workoutTitle: string;
    exercise: string;
    detail: string;
    restEndsAt: number;
    restTotalSeconds: number;
    imageUrl: string;
    workoutStartedAt: number;
  }): Promise<void>;
  cancel(): Promise<void>;
  drain(): Promise<{ actions: string[] }>;
  ensurePermission(): Promise<{ granted: boolean }>;
  addListener(event: "restActionPending", fn: () => void): Promise<{ remove: () => Promise<void> }>;
}

const Native = registerPlugin<WorkoutNotificationPlugin>("WorkoutNotification");
const ASKED_KEY = "anvil_notif_perm_asked";

function describe(state: ReturnType<typeof useActiveWorkoutStore.getState>) {
  const w = state.workout;
  if (!w) return null;
  const unit = useAuthStore.getState().user?.weight_unit ?? "kg";
  const current = findCurrentSet(w.exercises);
  if (current) {
    const ex = w.exercises[current.exerciseIndex];
    const idx = current.setIndex;
    const set = ex.sets[idx];
    const prev = ex.previous_sets?.[idx];
    const weight = set.weight_kg ?? prev?.weight_kg ?? null;
    const reps = set.reps ?? prev?.reps ?? null;
    const start = ex.tracking_type === "weight_reps" ? savedStartWeightKg(ex.exercise_id) : 0;
    const target =
      weight !== null && reps !== null
        ? ` · ${start > 0 ? "+" : ""}${formatWeight(Math.max(0, weight - start), unit)} ${unit} × ${reps}`
        : reps !== null
        ? ` · ${reps} reps`
        : "";
    const img = resolveExerciseMedia(ex.exercise_name, ex.image_urls, ex.exercise_slug)[0] ?? "";
    return { exercise: ex.exercise_name, detail: `Set ${idx + 1} of ${ex.sets.length}${target}`, title: w.title, image: img.startsWith("http") ? img : "", started: Date.parse(w.start_time) || 0 };
  }
  return { exercise: "All sets done", detail: "Finish your workout when you're ready", title: w.title, image: "", started: Date.parse(w.start_time) || 0 };
}

async function applyPending() {
  try {
    const { actions } = await Native.drain();
    const store = useActiveWorkoutStore.getState();
    for (const a of actions) {
      if (a === "add15") store.adjustRestTimer(15);
      else if (a === "sub15") store.adjustRestTimer(-15);
      else if (a === "skip") store.clearRestTimer();
    }
  } catch {
    // ignore
  }
}

/**
 * Mirrors the active workout into an ongoing notification on Android and a Live Activity on iPhone
 * (current set, rest countdown, -15s / Skip / +15s). Returns an unsubscribe function.
 */
export function initWorkoutNotification(): () => void {
  if (!isNativeApp()) return () => {};
  let lastKey = "";
  let hadWorkout = false;

  const push = async () => {
    const state = useActiveWorkoutStore.getState();
    const d = describe(state);
    if (!d) {
      if (hadWorkout || lastKey) {
        hadWorkout = false;
        lastKey = "";
        void Native.cancel().catch(() => {});
      }
      return;
    }
    const rt = state.restTimer && state.restTimer.endsAt > Date.now() ? state.restTimer : null;
    const key = JSON.stringify([d, rt?.endsAt ?? 0, rt?.totalSeconds ?? 0]);
    if (key === lastKey) return;
    lastKey = key;
    if (!hadWorkout) {
      hadWorkout = true;
      if (!localStorage.getItem(ASKED_KEY)) {
        try {
          localStorage.setItem(ASKED_KEY, "1");
          await Native.ensurePermission();
        } catch {
          // ignore
        }
      }
    }
    try {
      await Native.show({
        workoutTitle: d.title,
        exercise: d.exercise,
        detail: d.detail,
        imageUrl: d.image,
        workoutStartedAt: d.started,
        restEndsAt: rt?.endsAt ?? 0,
        restTotalSeconds: rt?.totalSeconds ?? 0,
      });
    } catch {
      // notifications unavailable
    }
  };

  // One left over from before the app was closed
  if (!useActiveWorkoutStore.getState().workout) void Native.cancel().catch(() => {});
  void push();
  const unsub = useActiveWorkoutStore.subscribe(() => void push());
  const onResume = () => void applyPending();
  window.addEventListener("anvilAppResume", onResume);
  let handle: { remove: () => Promise<void> } | null = null;
  void Native.addListener("restActionPending", () => void applyPending()).then((h) => {
    handle = h;
  });
  void applyPending();
  return () => {
    unsub();
    window.removeEventListener("anvilAppResume", onResume);
    void handle?.remove();
  };
}
