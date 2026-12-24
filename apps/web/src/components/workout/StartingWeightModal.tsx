import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { formatWeight, toKg, type WeightUnit } from "@anvil/shared";
import { apiPut } from "../../lib/api";
import { isBar, rememberLoad, type SavedLoad } from "../../lib/exercise-load";
import type { WorkoutExercise } from "../../lib/types";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { Button, Input, Label, Modal, cn, useToast } from "../ui/primitives";

const round3 = (n: number) => Math.round(n * 1000) / 1000;

function Choice<T>({ value, options, onChange }: { value: T; options: Array<{ v: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1.5">
      {options.map((o) => (
        <button
          key={o.label}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          className={cn(
            "min-h-11 flex-1 rounded-lg px-2 py-1.5 text-sm font-medium cursor-pointer",
            value === o.v ? "bg-primary text-on-primary" : "bg-raised text-ink-soft"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** What the machine or bar weighs with nothing on it. Saved per exercise, for this user. */
export function StartingWeightModal({
  ex,
  saved,
  hasHistory,
  unit,
  onClose,
}: {
  ex: WorkoutExercise;
  saved: SavedLoad | undefined;
  hasHistory: boolean;
  unit: WeightUnit;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const bar = isBar(ex.equipment);
  const [value, setValue] = useState(saved ? String(formatWeight(saved.start_weight_kg, unit)) : "");
  const [sides, setSides] = useState(bar ? 2 : saved?.plate_sides ?? (ex.equipment === "machine" ? 2 : 0));
  const [shift, setShift] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const typed = parseFloat(value.replace(",", "."));
  const oldKg = saved?.start_weight_kg ?? 0;
  const unchanged = saved !== undefined && typed === formatWeight(oldKg, unit);
  const newKg = unchanged ? oldKg : Number.isFinite(typed) && typed > 0 ? round3(toKg(typed, unit)) : 0;
  const deltaKg = round3(newKg - oldKg);
  // Bars are logged as a total already, so nothing that was logged has to move.
  const asks = !bar && deltaKg !== 0 && hasHistory;
  const amount = `${formatWeight(Math.abs(deltaKg), unit)} ${unit}`;

  const save = async () => {
    setBusy(true);
    const move = !bar && deltaKg !== 0 && (asks ? shift === true : true);
    try {
      await apiPut(`/api/v1/exercises/${ex.exercise_id}/load`, {
        start_weight_kg: newKg,
        plate_sides: sides,
        shift_past: move && hasHistory,
      });
      if (move) useActiveWorkoutStore.getState().shiftExerciseWeights(ex.exercise_id, deltaKg);
      // Show the new value in the same moment the numbers move, without waiting for a refetch.
      rememberLoad(queryClient, ex.exercise_id, newKg > 0 || sides > 0 ? { start_weight_kg: newKg, plate_sides: sides } : null);
      void queryClient.invalidateQueries();
      toast(newKg > 0 ? "Starting weight saved" : "Starting weight removed", "success");
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save the starting weight", "error");
      setBusy(false);
    }
  };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={bar ? "Bar weight" : "Starting weight"} description={ex.exercise_name} maxWidth="max-w-md">
      <div className="space-y-5">
        <div>
          <Label>{bar ? "What the bar weighs" : "What it weighs with nothing added"} ({unit})</Label>
          <Input
            type="number"
            inputMode="decimal"
            step="any"
            min={0}
            autoFocus
            value={value}
            placeholder={bar ? (unit === "lb" ? "45" : "20") : "0"}
            onChange={(e) => setValue(e.target.value)}
            className="text-lg font-bold tabular-nums"
          />
          <p className="mt-1.5 text-xs text-ink-muted">
            {bar
              ? "You keep logging the total, bar included. This makes the plate drawing right."
              : "In a workout you type only what you add. The total is what gets saved."}
          </p>
        </div>
        {!bar && (
          <div>
            <Label>Show the plates to load</Label>
            <Choice
              value={sides}
              onChange={setSides}
              options={[
                { v: 0, label: "Off" },
                { v: 1, label: "One side" },
                { v: 2, label: "Both sides" },
              ]}
            />
          </div>
        )}
        {asks && (
          <div>
            <Label>
              {deltaKg > 0 ? `Do the sets you already logged include these ${amount}?` : `Take ${amount} off the sets you already logged?`}
            </Label>
            <Choice<boolean | null>
              value={shift}
              onChange={setShift}
              options={
                deltaKg > 0
                  ? [
                      { v: true, label: `No, add ${amount}` },
                      { v: false, label: "Yes, leave them" },
                    ]
                  : [
                      { v: true, label: `Yes, take ${amount} off` },
                      { v: false, label: "No, leave them" },
                    ]
              }
            />
            {shift && <p className="mt-1.5 text-xs text-ink-muted">Changes this exercise in all past workouts and routines, and recalculates your records.</p>}
          </div>
        )}
        <Button className="w-full" onClick={() => void save()} disabled={busy || (asks && shift === null)}>
          Save
        </Button>
      </div>
    </Modal>
  );
}
