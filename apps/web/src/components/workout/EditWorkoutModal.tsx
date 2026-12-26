import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react";
import { formatWeight, toKg, type SetType } from "@anvil/shared";
import { apiPut } from "../../lib/api";
import { deviceTimeZone } from "../../lib/local-day";
import type { Exercise, Workout, WorkoutExercise, WorkoutSet } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Button, Input, Label, Modal, Textarea, cn, useToast } from "../ui/primitives";
import { ExercisePickerModal } from "./ExercisePickerModal";
import { SetTypeMark, setTypeCls } from "./SetTypeMark";
import { SetTypeSheet } from "./SetTypeSheet";

/** ISO timestamp -> value for <input type="datetime-local"> in local time. */
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : undefined);


let uid = 0;
const nextKey = () => `edit-${++uid}`;

interface DraftExercise extends WorkoutExercise {
  clientId: string;
  sets: Array<WorkoutSet & { clientId: string }>;
}

function toDraft(w: Workout): DraftExercise[] {
  return w.exercises.map((ex) => ({
    ...ex,
    clientId: nextKey(),
    sets: ex.sets.map((s) => ({ ...s, clientId: nextKey() })),
  }));
}

export function EditWorkoutModal({
  workout,
  open,
  onOpenChange,
}: {
  workout: Workout | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const unit = user?.weight_unit ?? "kg";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [gym, setGym] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [items, setItems] = useState<DraftExercise[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [typeSheet, setTypeSheet] = useState<{ ex: number; set: number } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !workout) return;
    setTitle(workout.title);
    setDescription(workout.description ?? "");
    setGym(workout.gym ?? "");
    setStart(toLocalInput(workout.start_time));
    setEnd(toLocalInput(workout.end_time ?? workout.start_time));
    setItems(toDraft(workout));
    setTypeSheet(null);
  }, [open, workout]);

  const patchSet = (ei: number, si: number, patch: Partial<WorkoutSet>) =>
    setItems((prev) =>
      prev.map((ex, i) =>
        i !== ei ? ex : { ...ex, sets: ex.sets.map((s, j) => (j === si ? { ...s, ...patch } : s)) }
      )
    );

  const addSet = (ei: number) =>
    setItems((prev) =>
      prev.map((ex, i) => {
        if (i !== ei) return ex;
        const last = ex.sets[ex.sets.length - 1];
        const next = {
          clientId: nextKey(),
          set_index: ex.sets.length,
          set_type: "normal" as SetType,
          weight_kg: last?.weight_kg ?? null,
          reps: last?.reps ?? null,
          distance_km: last?.distance_km ?? null,
          duration_seconds: last?.duration_seconds ?? null,
          rpe: null,
          is_completed: true,
        };
        return { ...ex, sets: [...ex.sets, next] };
      })
    );

  const removeSet = (ei: number, si: number) =>
    setItems((prev) => prev.map((ex, i) => (i !== ei ? ex : { ...ex, sets: ex.sets.filter((_, j) => j !== si) })));

  const removeExercise = (ei: number) => setItems((prev) => prev.filter((_, i) => i !== ei));

  const moveExercise = (ei: number, dir: -1 | 1) =>
    setItems((prev) => {
      const j = ei + dir;
      if (j < 0 || j >= prev.length) return prev;
      const copy = [...prev];
      [copy[ei], copy[j]] = [copy[j], copy[ei]];
      return copy;
    });

  const addExercises = (picked: Exercise[]) =>
    setItems((prev) => [
      ...prev,
      ...picked.map<DraftExercise>((e) => ({
        clientId: nextKey(),
        exercise_id: e.id,
        exercise_slug: e.slug,
        exercise_name: e.name,
        primary_muscle: e.primary_muscle,
        secondary_muscles: e.secondary_muscles ?? [],
        equipment: e.equipment,
        tracking_type: e.tracking_type,
        image_urls: e.image_urls,
        order_index: prev.length,
        superset_id: null,
        rest_seconds: null,
        notes: null,
        previous_sets: [],
        sets: [
          {
            clientId: nextKey(),
            set_index: 0,
            set_type: "normal",
            weight_kg: null,
            reps: null,
            distance_km: null,
            duration_seconds: null,
            rpe: null,
            is_completed: true,
          },
        ],
      })),
    ]);

  const totals = useMemo(() => {
    let sets = 0;
    let volume = 0;
    for (const ex of items)
      for (const s of ex.sets) {
        if (!s.is_completed) continue;
        sets++;
        if (s.set_type !== "warmup" && s.weight_kg && s.reps) volume += s.weight_kg * s.reps;
      }
    return { sets, volume };
  }, [items]);

  const save = async () => {
    if (!workout) return;
    if (!title.trim()) {
      toast("Give the workout a title.", "error");
      return;
    }
    if (items.length === 0) {
      toast("A workout needs at least one exercise.", "error");
      return;
    }
    if (start && end && new Date(end) < new Date(start)) {
      toast("The end time is before the start time.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await apiPut<{ hevy?: { status: string; error?: string | null } }>(`/api/v1/workouts/${workout.id}`, {
        title: title.trim(),
        description: description.trim() || null,
        gym: gym.trim() || null,
        start_time: fromLocalInput(start),
        end_time: fromLocalInput(end),
        exercises: items.map((ex, i) => ({
          exercise_id: ex.exercise_id,
          order_index: i,
          superset_id: ex.superset_id ?? null,
          rest_seconds: ex.rest_seconds ?? null,
          notes: ex.notes ?? null,
          sets: ex.sets.map((s, j) => ({
            set_index: j,
            set_type: s.set_type,
            weight_kg: s.weight_kg,
            reps: s.reps,
            distance_km: s.distance_km,
            duration_seconds: s.duration_seconds,
            rpe: s.rpe,
            is_completed: s.is_completed,
            completed_at: s.completed_at ?? null,
          })),
        })),
      });
      for (const key of ["workouts", "analytics", "exercise-history", "exercise-detail", "social", "profile"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast("Workout updated, PRs recalculated", "success");
      if (res.hevy?.status === "synced") toast("Hevy updated too", "success");
      else if (res.hevy?.status === "failed") toast(`Hevy update failed: ${res.hevy.error ?? "unknown error"}`, "error");
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save changes", "error");
    } finally {
      setSaving(false);
    }
  };

  const num = (v: string) => (v === "" ? null : Number(v));
  const gyms = user?.gyms ?? [];

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title="Edit workout"
        maxWidth="max-w-2xl"
        fullScreenMobile
      >
        {workout && (
          <div className="space-y-5 min-w-0">
            <div className="space-y-3">
              <div>
                <Label>Title</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              </div>
              <div>
                <Label>Notes</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  placeholder="How did it go?"
                />
              </div>
              <div>
                <Label>Gym</Label>
                <Input
                  value={gym}
                  onChange={(e) => setGym(e.target.value)}
                  list="edit-workout-gyms"
                  placeholder="No gym"
                  maxLength={120}
                />
                <datalist id="edit-workout-gyms">
                  {gyms.map((g) => (
                    <option key={g} value={g} />
                  ))}
                </datalist>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label>Started</Label>
                  <Input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
                </div>
                <div>
                  <Label>Finished</Label>
                  <Input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
                </div>
              </div>
              {workout?.time_zone && workout.time_zone !== deviceTimeZone() && (
                <p className="text-xs text-ink-muted">Shown in the time where you are now.</p>
              )}
            </div>

            {items.map((ex, ei) => {
              const isDuration = ex.tracking_type === "duration";
              const isDistDur = ex.tracking_type === "distance_duration";
              let working = 0;
              return (
                <div key={ex.clientId} className="rounded-2xl bg-surface p-3 space-y-2">
                  <div className="flex items-center gap-1">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-ink-soft">{ex.exercise_name}</div>
                    </div>
                    <Button size="icon" variant="ghost" title="Move up" disabled={ei === 0} onClick={() => moveExercise(ei, -1)}>
                      <ChevronUp className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Move down"
                      disabled={ei === items.length - 1}
                      onClick={() => moveExercise(ei, 1)}
                    >
                      <ChevronDown className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="ghost" title="Remove exercise" onClick={() => removeExercise(ei)}>
                      <Trash2 className="h-4 w-4 text-danger" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-[2.25rem_1fr_1fr_2.25rem_2rem] items-center gap-1.5 px-0.5 text-xs font-semibold uppercase tracking-wide text-ink-faint">
                    <span className="text-center">Set</span>
                    <span className="text-center">{isDistDur ? "km" : isDuration ? "" : unit}</span>
                    <span className="text-center">{isDuration || isDistDur ? "sec" : "reps"}</span>
                    <span className="text-center">
                      <Check className="mx-auto h-3 w-3" />
                    </span>
                    <span />
                  </div>

                  {ex.sets.map((s, si) => {
                    if (s.set_type !== "warmup") working++;
                    return (
                      <div
                        key={s.clientId}
                        className="grid grid-cols-[2.25rem_1fr_1fr_2.25rem_2rem] items-center gap-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => setTypeSheet({ ex: ei, set: si })}
                          className={cn("h-10 rounded-lg text-sm font-bold cursor-pointer", setTypeCls(s.set_type, "bg-ink/[0.06] text-ink"))}
                          title="Change set type"
                        >
                          <SetTypeMark type={s.set_type} number={working} />
                        </button>
                        {isDistDur ? (
                          <Input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            value={s.distance_km ?? ""}
                            onChange={(e) => patchSet(ei, si, { distance_km: num(e.target.value) })}
                            className="h-10 px-1 text-center font-bold tabular-nums"
                          />
                        ) : (
                          <Input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            disabled={isDuration}
                            placeholder={isDuration ? "—" : "0"}
                            value={s.weight_kg !== null && s.weight_kg !== undefined ? formatWeight(s.weight_kg, unit) : ""}
                            onChange={(e) =>
                              patchSet(ei, si, {
                                weight_kg: e.target.value === "" ? null : toKg(parseFloat(e.target.value) || 0, unit),
                              })
                            }
                            className="h-10 px-1 text-center font-bold tabular-nums"
                          />
                        )}
                        {isDuration || isDistDur ? (
                          <Input
                            type="number"
                            inputMode="numeric"
                            value={s.duration_seconds ?? ""}
                            onChange={(e) => patchSet(ei, si, { duration_seconds: num(e.target.value) })}
                            className="h-10 px-1 text-center font-bold tabular-nums"
                          />
                        ) : (
                          <Input
                            type="number"
                            inputMode="numeric"
                            placeholder="0"
                            value={s.reps ?? ""}
                            onChange={(e) =>
                              patchSet(ei, si, {
                                reps: e.target.value === "" ? null : parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="h-10 px-1 text-center font-bold tabular-nums"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => patchSet(ei, si, { is_completed: !s.is_completed })}
                          aria-label={s.is_completed ? "Mark not done" : "Mark done"}
                          className={cn(
                            "flex h-10 items-center justify-center rounded-lg cursor-pointer transition-colors",
                            s.is_completed ? "bg-primary text-on-primary" : "bg-ink/[0.06] text-ink-faint"
                          )}
                        >
                          <Check className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSet(ei, si)}
                          aria-label="Delete set"
                          className="flex h-10 items-center justify-center rounded-lg text-danger cursor-pointer hover:bg-ink/[0.06]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}

                  <Button type="button" variant="secondary" className="w-full" onClick={() => addSet(ei)}>
                    <Plus className="h-4 w-4" /> Add set
                  </Button>
                </div>
              );
            })}

            <Button type="button" variant="secondary" className="w-full" onClick={() => setPickerOpen(true)}>
              <Plus className="h-4 w-4" /> Add exercise
            </Button>

            <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-3 border-t border-ink/[0.08] bg-surface px-4 py-3 sm:-mx-5 sm:px-5">
              <div className="text-xs text-ink-muted tabular-nums">
                {totals.sets} sets · {Math.round(formatWeight(totals.volume, unit)).toLocaleString()} {unit}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="button" onClick={save} disabled={saving}>
                  {saving ? "Saving..." : "Save changes"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ExercisePickerModal
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        multiSelect
        onSelectMultiple={(list) => {
          addExercises(list);
          setPickerOpen(false);
        }}
      />

      {typeSheet && items[typeSheet.ex]?.sets[typeSheet.set] && (
        <SetTypeSheet
          open
          current={items[typeSheet.ex].sets[typeSheet.set].set_type}
          workingNumber={
            items[typeSheet.ex].sets.slice(0, typeSheet.set + 1).filter((s) => s.set_type !== "warmup").length
          }
          canRemove={items[typeSheet.ex].sets.length > 1}
          onSelect={(t) => {
            patchSet(typeSheet.ex, typeSheet.set, { set_type: t });
            setTypeSheet(null);
          }}
          onRemove={() => {
            removeSet(typeSheet.ex, typeSheet.set);
            setTypeSheet(null);
          }}
          onClose={() => setTypeSheet(null)}
        />
      )}
    </>
  );
}
