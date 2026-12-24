import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { apiGet } from "../../lib/api";
import {
  defaultRepRange,
  defaultStep,
  suggestProgression,
  type ProgressionSession,
  type ProgressionSuggestion,
} from "../../lib/progression";
import type { LoadView } from "../../lib/exercise-load";
import type { Routine, WorkoutExercise } from "../../lib/types";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { cn } from "../ui/primitives";

const ACTION_LABEL: Record<ProgressionSuggestion["action"], string> = {
  start: "Start here",
  increase: "Add weight",
  add_reps: "Add reps",
  hold: "Repeat load",
  deload: "Deload",
};

/** "Next target" suggestion from the user's own history; one tap fills the open sets. */
export function ProgressionChip({
  ex,
  exIndex,
  unit,
  load,
}: {
  ex: WorkoutExercise;
  exIndex: number;
  unit: "kg" | "lb";
  load: LoadView;
}) {
  const updateSet = useActiveWorkoutStore((s) => s.updateSet);
  const [open, setOpen] = useState(false);
  const eligible = ex.tracking_type === "weight_reps" || ex.tracking_type === "bodyweight_reps";

  const { data } = useQuery({
    queryKey: ["exercise-history", ex.exercise_id, "progression"],
    queryFn: () => apiGet<{ sessions: ProgressionSession[] }>(`/api/v1/exercises/${ex.exercise_id}/history?limit=8`),
    staleTime: 5 * 60_000,
    enabled: eligible,
  });

  // A rep range set in the routine (e.g. 6-8) wins over the built-in guess.
  const routineId = useActiveWorkoutStore((s) => s.workout?.routine_id ?? null);
  const { data: routinesData } = useQuery({
    queryKey: ["routines", false],
    queryFn: () => apiGet<{ routines: Routine[] }>("/api/v1/routines"),
    staleTime: 60_000,
    enabled: eligible && routineId !== null,
  });
  const routineRange = useMemo(() => {
    const routine = routinesData?.routines.find((r) => r.id === routineId);
    const rex = routine?.exercises.find((e) => e.exercise_id === ex.exercise_id);
    const sets = (rex?.sets ?? []).filter(
      (x) => x.set_type !== "warmup" && x.target_reps_min != null && x.target_reps_max != null && x.target_reps_max > x.target_reps_min
    );
    if (sets.length === 0) return null;
    return {
      min: Math.min(...sets.map((x) => x.target_reps_min as number)),
      max: Math.max(...sets.map((x) => x.target_reps_max as number)),
    };
  }, [routinesData, routineId, ex.exercise_id]);

  const suggestion = useMemo(() => {
    if (!data?.sessions?.length) return null;
    return suggestProgression({
      sessions: data.sessions,
      unit,
      repRange: routineRange ?? defaultRepRange(ex.primary_muscle, ex.equipment),
      step: defaultStep(ex.equipment, unit),
      base: load.adds ? load.start : 0,
    });
  }, [data, unit, ex.primary_muscle, ex.equipment, routineRange, load.adds, load.start]);

  if (!eligible || !suggestion) return null;

  const apply = () => {
    ex.sets.forEach((set, i) => {
      if (set.is_completed || set.set_type === "warmup") return;
      updateSet(exIndex, i, { weight_kg: suggestion.weight_kg, reps: suggestion.reps });
    });
  };

  const down = suggestion.action === "deload" || suggestion.status === "regressing";
  const Icon = down ? TrendingDown : suggestion.action === "increase" ? TrendingUp : Sparkles;

  return (
    <div className="px-3 pt-1">
      <div
        className={cn(
          "rounded-xl border px-2.5 py-2",
          down ? "border-warning/30 bg-warning/10" : "border-ink/40 bg-ink/10"
        )}
      >
        <div className="flex items-center gap-2">
          <Icon className={cn("w-4 h-4 shrink-0", down ? "text-warning" : "text-ink")} />
          <button type="button" onClick={apply} className="min-w-0 flex-1 text-left cursor-pointer" title="Tap to fill your open sets">
            <span className="text-xs uppercase tracking-wide text-ink-muted">{ACTION_LABEL[suggestion.action]}</span>
            <span className="ml-2 text-sm font-bold text-ink tabular-nums">
              {load.adds ? `+${load.show(suggestion.weight_kg)}` : suggestion.weight} {unit} × {suggestion.reps}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label="Why this suggestion"
            className="inline-flex items-center gap-0.5 text-xs text-ink-muted hover:text-ink cursor-pointer"
          >
            Why
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
        {open && (
          <div className="mt-2 space-y-1.5 text-xs text-ink-soft">
            {suggestion.reasons.map((r, i) => (
              <p key={i}>{r}</p>
            ))}
            <p className="text-ink-faint">
              Est. 1RM {suggestion.e1rm} {unit}
              {suggestion.trend_pct !== null && ` · ${suggestion.trend_pct >= 0 ? "+" : ""}${suggestion.trend_pct}% vs recent`} · range{" "}
              {suggestion.rep_range.min}-{suggestion.rep_range.max}{routineRange ? " (your routine)" : ""} · confidence {suggestion.confidence}
              {suggestion.status === "stalled" && " · plateau"}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
