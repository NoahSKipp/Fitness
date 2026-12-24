import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@anvil/shared";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { loadView, useExerciseLoads } from "../../lib/exercise-load";
import { findCurrentSet } from "../../lib/current-set";
import { playRestCompleteAlert } from "../../lib/audio";
import { Button } from "../ui/primitives";

export function RestTimerBar() {
  const { workout, restTimer, adjustRestTimer, clearRestTimer } = useActiveWorkoutStore();
  const soundEnabled = useAuthStore((s) => s.user?.rest_timer_sound ?? true);
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const [remaining, setRemaining] = useState(0);
  const alertedForRef = useRef<number | null>(null);

  useEffect(() => {
    if (!restTimer) {
      setRemaining(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((restTimer.endsAt - Date.now()) / 1000));
      setRemaining(rem);
      if (rem === 0 && alertedForRef.current !== restTimer.endsAt) {
        alertedForRef.current = restTimer.endsAt;
        playRestCompleteAlert(soundEnabled);
        setTimeout(() => clearRestTimer(), 800);
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [restTimer, soundEnabled, clearRestTimer]);

  const loads = useExerciseLoads();

  if (!restTimer) return null;

  const cur = workout ? findCurrentSet(workout.exercises) : null;
  const ex = cur && workout ? workout.exercises[cur.exerciseIndex] : null;
  const set = ex && cur ? ex.sets[cur.setIndex] : null;
  const ghost = ex && cur ? ex.previous_sets[cur.setIndex] : null;
  const kg = set?.weight_kg ?? ghost?.weight_kg ?? null;
  const reps = set?.reps ?? ghost?.reps ?? null;
  const load = ex ? loadView(loads[ex.exercise_id], ex.equipment, unit) : null;
  const next = ex && load
    ? `Next: ${ex.exercise_name}${kg !== null && reps !== null ? `, ${load.adds ? "+" : ""}${load.show(kg)} ${unit} × ${reps}` : ""}`
    : null;

  const pct = Math.max(0, Math.min(100, (remaining / Math.max(1, restTimer.totalSeconds)) * 100));

  return (
    <div className="animate-fade-up bg-surface px-4 py-3 shrink-0 safe-pb">
      <div className="flex items-end justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="text-sm text-ink-muted">Rest</div>
          <div
            role="timer"
            className="font-stat text-7xl font-bold leading-[0.85] text-ink"
          >
            {formatDuration(remaining).replace(/^0/, "")}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button variant="secondary" aria-label="15 seconds less" onClick={() => adjustRestTimer(-15)}>
            −15
          </Button>
          <Button variant="secondary" aria-label="15 seconds more" onClick={() => adjustRestTimer(15)}>
            +15
          </Button>
          <Button onClick={clearRestTimer}>Skip</Button>
        </div>
      </div>
      {next && <div className="mb-3 truncate text-sm text-ink-soft tabular-nums">{next}</div>}
      <div className="h-1.5 w-full rounded-sm bg-ink/10 overflow-hidden">
        <div
          className="h-full bg-accent transition-[width] duration-300 ease-linear"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
