import { useWorkoutPrefs } from "../../lib/workout-prefs";
import { useEffect, useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowRightLeft, ArrowUp, Copy, GripVertical, Link2, MoreVertical, Plus, Trash2 } from "lucide-react";
import {
  SUPERSET_COLORS,
  formatWeight,
  rirToRpe,
  rpeToRir,
  toKg,
  type SetType,
} from "@anvil/shared";
import { apiGet, apiPost, apiPut } from "../../lib/api";
import type { Exercise, Routine, RoutineExercise, RoutineFolder, RoutineSet } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Button, Input, Label, Modal, SelectNative, Textarea, cn, useToast } from "../ui/primitives";
import { ExerciseDetailModal } from "./ExerciseDetailModal";
import { ExercisePickerModal } from "./ExercisePickerModal";

const SET_TYPE_CYCLE: SetType[] = ["normal", "warmup", "failure", "dropset"];
const SET_TYPE_BADGE: Record<SetType, { label: string; cls: string }> = {
  normal: { label: "", cls: "bg-[#1d1a18] text-[#ece7e1]" },
  warmup: { label: "W", cls: "bg-[#F59E0B]/20 text-[#FBBF24]" },
  failure: { label: "F", cls: "bg-[#F43F5E]/20 text-[#FB7185]" },
  dropset: { label: "D", cls: "bg-[#06B6D4]/20 text-[#22D3EE]" },
};

const REST_OPTIONS = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];

interface DraftExercise extends RoutineExercise {
  clientId: string;
}

function SortableExerciseCard({
  item,
  index,
  unit,
  rpeMode,
  onChange,
  onRemove,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  otherRoutines,
  onMoveToRoutine,
}: {
  onDuplicate: () => void;
  onMoveUp: (() => void) | null;
  onMoveDown: (() => void) | null;
  otherRoutines: { id: string; name: string }[];
  onMoveToRoutine: (routineId: string) => void;
  item: DraftExercise;
  index: number;
  unit: "kg" | "lb";
  rpeMode: "rpe" | "rir";
  onChange: (next: DraftExercise) => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: item.clientId,
  });
  const style = { transform: CSS.Translate.toString(transform), transition };
  const { prefs: uiPrefs } = useWorkoutPrefs();
  const rpeCols = uiPrefs.showRpe
    ? "grid-cols-[44px_1fr_1fr_1fr_32px]"
    : "grid-cols-[44px_1fr_1fr_32px]";
  const hasSuperset = item.superset_id !== null && item.superset_id !== undefined;
  const ssColor = hasSuperset
    ? SUPERSET_COLORS[Math.abs(item.superset_id!) % SUPERSET_COLORS.length]
    : undefined;

  const updateSet = (idx: number, patch: Partial<RoutineSet>) => {
    const sets = item.sets.slice();
    sets[idx] = { ...sets[idx], ...patch };
    onChange({ ...item, sets });
  };

  return (
    <div
      ref={setNodeRef}
      style={{
        ...style,
        borderLeftColor: ssColor,
        borderLeftWidth: ssColor ? 4 : 1,
      }}
      className="rounded-xl bg-[#0d0c0a] border border-white/[0.08] p-3.5 space-y-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            className="p-1 text-[#8a8178] hover:text-white cursor-grab active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-accent-soft truncate">
              {item.exercise_name}
            </div>
            <div className="text-xs text-[#8a8178] capitalize">
              {item.primary_muscle.replace(/_/g, " ")} · {item.equipment.replace(/_/g, " ")}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            title="Cycle Superset Group (0-based: SS A, SS B, ...)"
            onClick={() => {
              const nextSs = !hasSuperset ? 0 : item.superset_id! >= 3 ? null : item.superset_id! + 1;
              onChange({ ...item, superset_id: nextSs });
            }}
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium border cursor-pointer transition-colors",
              hasSuperset
                ? "text-white border-white/20"
                : "text-[#a39a91] border-white/8 hover:text-white"
            )}
            style={hasSuperset ? { backgroundColor: `${ssColor}33` } : undefined}
          >
            <Link2 className="w-3 h-3" />
            {hasSuperset ? `SS ${String.fromCharCode(65 + item.superset_id!)}` : "SS"}
          </button>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="Exercise menu"
                className="p-1.5 text-[#8a8178] hover:text-white rounded-lg hover:bg-white/[0.08] cursor-pointer"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                className="z-[80] min-w-[190px] rounded-xl bg-[#1d1a18] border border-white/10 p-1 shadow-2xl text-sm text-[#ece7e1]"
              >
                <DropdownMenu.Item onSelect={onDuplicate} className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2 data-[disabled]:opacity-40 data-[disabled]:cursor-default">
                  <Copy className="w-4 h-4" /> Duplicate exercise
                </DropdownMenu.Item>
                <DropdownMenu.Item disabled={!onMoveUp} onSelect={() => onMoveUp?.()} className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2 data-[disabled]:opacity-40 data-[disabled]:cursor-default">
                  <ArrowUp className="w-4 h-4" /> Move up
                </DropdownMenu.Item>
                <DropdownMenu.Item disabled={!onMoveDown} onSelect={() => onMoveDown?.()} className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2 data-[disabled]:opacity-40 data-[disabled]:cursor-default">
                  <ArrowDown className="w-4 h-4" /> Move down
                </DropdownMenu.Item>
                <DropdownMenu.Sub>
                  <DropdownMenu.SubTrigger className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2 data-[disabled]:opacity-40 data-[disabled]:cursor-default">
                    <ArrowRightLeft className="w-4 h-4" /> Move to routine
                  </DropdownMenu.SubTrigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.SubContent
                      sideOffset={6}
                      className="z-[80] min-w-[170px] max-h-64 overflow-y-auto rounded-xl bg-[#1d1a18] border border-white/10 p-1 shadow-2xl text-sm text-[#ece7e1]"
                    >
                      {otherRoutines.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-[#8a8178]">No other routines</div>
                      ) : (
                        otherRoutines.map((r) => (
                          <DropdownMenu.Item
                            key={r.id}
                            onSelect={() => onMoveToRoutine(r.id)}
                            className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06]"
                          >
                            {r.name}
                          </DropdownMenu.Item>
                        ))
                      )}
                    </DropdownMenu.SubContent>
                  </DropdownMenu.Portal>
                </DropdownMenu.Sub>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
          <button
            type="button"
            onClick={onRemove}
            className="p-1.5 text-[#8a8178] hover:text-[#FB7185] rounded-lg hover:bg-[#F43F5E]/10 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Input
          placeholder="Exercise notes..."
          value={item.notes ?? ""}
          onChange={(e) => onChange({ ...item, notes: e.target.value })}
          className="h-8 text-xs"
        />
        <SelectNative
          value={item.rest_seconds ?? 0}
          onChange={(e) => {
            const val = Number(e.target.value);
            onChange({ ...item, rest_seconds: val === 0 ? null : val });
          }}
          className="h-8 text-xs"
        >
          {REST_OPTIONS.map((sec) => (
            <option key={sec} value={sec}>
              {sec === 0 ? "Rest Timer: OFF" : `Rest: ${sec}s`}
            </option>
          ))}
        </SelectNative>
      </div>

      {/* Sets Table */}
      <div className="space-y-1.5">
        <div className={cn("grid gap-1.5 text-xs font-semibold uppercase text-[#8a8178] px-1", rpeCols)}>
          <span>Set</span>
          <span>{item.tracking_type === "distance_duration" ? "KM" : unit.toUpperCase()}</span>
          <span>
            {item.tracking_type === "duration" || item.tracking_type === "distance_duration"
              ? "SEC"
              : "REPS"}
          </span>
          {uiPrefs.showRpe && <span>{rpeMode.toUpperCase()}</span>}
          <span />
        </div>
        {item.sets.map((s, sIdx) => {
          const badge = SET_TYPE_BADGE[s.set_type];
          const displayWeight =
            s.target_weight_kg !== null ? String(formatWeight(s.target_weight_kg, unit)) : "";
          const displayEffort =
            s.target_rpe !== null
              ? String(rpeMode === "rir" ? rpeToRir(s.target_rpe) : s.target_rpe)
              : "";
          return (
            <div
              key={`${index}-${sIdx}`}
              className={cn("grid gap-1.5 items-center", rpeCols)}
            >
              <button
                type="button"
                onClick={() => {
                  const nextType =
                    SET_TYPE_CYCLE[(SET_TYPE_CYCLE.indexOf(s.set_type) + 1) % SET_TYPE_CYCLE.length];
                  updateSet(sIdx, { set_type: nextType });
                }}
                className={cn(
                  "h-9 rounded-lg text-xs font-bold font-mono tabular-nums cursor-pointer",
                  badge.cls
                )}
              >
                {badge.label || sIdx + 1}
              </button>
              {item.tracking_type === "distance_duration" ? (
                <Input
                  type="number"
                  step="any"
                  placeholder="5.0"
                  value={s.target_distance_km ?? ""}
                  onChange={(e) =>
                    updateSet(sIdx, {
                      target_distance_km: e.target.value === "" ? null : parseFloat(e.target.value) || 0,
                    })
                  }
                  className="h-9 text-center font-mono text-xs tabular-nums px-1"
                />
              ) : (
                <Input
                  type="number"
                  step="any"
                  placeholder="—"
                  value={displayWeight}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateSet(sIdx, {
                      target_weight_kg: v === "" ? null : toKg(parseFloat(v) || 0, unit),
                    });
                  }}
                  className="h-9 text-center font-mono text-xs tabular-nums px-1"
                />
              )}
              {item.tracking_type === "duration" || item.tracking_type === "distance_duration" ? (
                <Input
                  type="number"
                  placeholder="1800"
                  value={s.target_duration_seconds ?? ""}
                  onChange={(e) =>
                    updateSet(sIdx, {
                      target_duration_seconds:
                        e.target.value === "" ? null : parseInt(e.target.value, 10) || 0,
                    })
                  }
                  className="h-9 text-center font-mono text-xs tabular-nums px-1"
                />
              ) : (
                <RepsTargetInput
                  value={s}
                  onChange={(patch) => updateSet(sIdx, patch)}
                />
              )}
              {uiPrefs.showRpe && (
              <Input
                type="number"
                step="0.5"
                placeholder="—"
                value={displayEffort}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "") {
                    updateSet(sIdx, { target_rpe: null });
                    return;
                  }
                  const num = parseFloat(v);
                  if (!Number.isFinite(num)) return;
                  updateSet(sIdx, {
                    target_rpe: rpeMode === "rir" ? rirToRpe(num) : Math.max(5, Math.min(10, num)),
                  });
                }}
                className="h-9 text-center font-mono text-xs tabular-nums px-1"
              />
              )}
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...item,
                    sets: item.sets
                      .filter((_, i) => i !== sIdx)
                      .map((st, i) => ({ ...st, set_index: i })),
                  })
                }
                className="h-8 w-8 flex items-center justify-center text-[#8a8178] hover:text-[#FB7185] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-full mt-1"
          onClick={() => {
            const last = item.sets[item.sets.length - 1];
            onChange({
              ...item,
              sets: [
                ...item.sets,
                {
                  set_index: item.sets.length,
                  set_type: "normal",
                  target_weight_kg: last?.target_weight_kg ?? null,
                  target_reps: last?.target_reps ?? 10,
                  target_reps_min: last?.target_reps_min ?? null,
                  target_reps_max: last?.target_reps_max ?? null,
                  target_distance_km: last?.target_distance_km ?? null,
                  target_duration_seconds: last?.target_duration_seconds ?? null,
                  target_rpe: last?.target_rpe ?? null,
                },
              ],
            });
          }}
        >
          <Plus className="w-3.5 h-3.5" /> Add Set
        </Button>
      </div>
    </div>
  );
}

/** Reps target for one set: "10" for a fixed number or "6-8" for a rep range. */
function repsLabel(s: { target_reps: number | null; target_reps_min?: number | null; target_reps_max?: number | null }): string {
  if (s.target_reps_min != null && s.target_reps_max != null && s.target_reps_max > s.target_reps_min) {
    return `${s.target_reps_min}-${s.target_reps_max}`;
  }
  return s.target_reps != null ? String(s.target_reps) : "";
}

function parseRepsTarget(text: string): { target_reps: number | null; target_reps_min: number | null; target_reps_max: number | null } | null {
  const t = text.trim();
  if (t === "") return { target_reps: null, target_reps_min: null, target_reps_max: null };
  const range = /^(\d{1,3})\s*[-–—]\s*(\d{1,3})$/.exec(t);
  if (range) {
    const lo = parseInt(range[1], 10);
    const hi = parseInt(range[2], 10);
    if (hi > lo) return { target_reps: lo, target_reps_min: lo, target_reps_max: hi };
    return { target_reps: lo, target_reps_min: null, target_reps_max: null };
  }
  if (/^\d{1,3}$/.test(t)) return { target_reps: parseInt(t, 10), target_reps_min: null, target_reps_max: null };
  return null; // still typing, e.g. "6-"
}

function RepsTargetInput({
  value,
  onChange,
}: {
  value: { target_reps: number | null; target_reps_min?: number | null; target_reps_max?: number | null };
  onChange: (patch: { target_reps: number | null; target_reps_min: number | null; target_reps_max: number | null }) => void;
}) {
  const shown = repsLabel(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => {
    // Follow outside changes (e.g. a copied set) but not our own half-typed text.
    setDraft((d) => (parseRepsTarget(d) && repsLabel({ target_reps: null, ...(parseRepsTarget(d) as object) }) === shown ? d : shown));
  }, [shown]);
  return (
    <Input
      type="text"
      inputMode="text"
      placeholder="6-8"
      aria-label="Target reps or rep range"
      value={draft}
      onChange={(e) => {
        const text = e.target.value.replace(/[^0-9\-–—\s]/g, "");
        setDraft(text);
        const parsed = parseRepsTarget(text);
        if (parsed) onChange(parsed);
      }}
      className="h-9 text-center font-mono text-xs tabular-nums px-1"
    />
  );
}

export function RoutineBuilderModal({
  open,
  onOpenChange,
  routine,
  folders,
  defaultFolderId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  routine: Routine | null;
  folders: RoutineFolder[];
  defaultFolderId?: string | null;
  onSaved: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const unit = user?.weight_unit ?? "kg";
  const rpeMode = user?.rpe_mode ?? "rpe";
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [folderId, setFolderId] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [exercises, setExercises] = useState<DraftExercise[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailExerciseId, setDetailExerciseId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    if (!open) return;
    if (routine) {
      setName(routine.name);
      setFolderId(routine.folder_id ?? "");
      setNotes(routine.notes ?? "");
      setExercises(
        routine.exercises.map((e, i) => ({
          ...e,
          clientId: e.id ?? `draft-${i}-${Date.now()}`,
        }))
      );
    } else {
      setName("");
      setFolderId(defaultFolderId ?? "");
      setNotes("");
      setExercises([]);
    }
  }, [open, routine, defaultFolderId]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = exercises.findIndex((e) => e.clientId === active.id);
    const newIdx = exercises.findIndex((e) => e.clientId === over.id);
    if (oldIdx >= 0 && newIdx >= 0) {
      setExercises((prev) => arrayMove(prev, oldIdx, newIdx));
    }
  };

  const { data: allRoutines, refetch: refetchRoutines } = useQuery({
    queryKey: ["routines-picker"],
    queryFn: () => apiGet<{ routines: Routine[] }>("/api/v1/routines"),
    enabled: open,
  });
  const otherRoutines = (allRoutines?.routines ?? [])
    .filter((r) => r.id !== routine?.id)
    .map((r) => ({ id: r.id, name: r.name }));

  const toPayloadExercise = (ex: DraftExercise, i: number) => ({
    exercise_id: ex.exercise_id,
    order_index: i,
    superset_id: null,
    rest_seconds: ex.rest_seconds,
    notes: ex.notes?.trim() || null,
    sets: ex.sets.map((s, j) => ({
      set_index: j,
      set_type: s.set_type,
      target_weight_kg: s.target_weight_kg,
      target_reps: s.target_reps,
      target_reps_min: s.target_reps_min ?? null,
      target_reps_max: s.target_reps_max ?? null,
      target_distance_km: s.target_distance_km ?? null,
      target_duration_seconds: s.target_duration_seconds ?? null,
      target_rpe: s.target_rpe,
    })),
  });

  const handleMoveToRoutine = async (idx: number, targetId: string) => {
    const ex = exercises[idx];
    const target = allRoutines?.routines.find((r) => r.id === targetId);
    if (!ex || !target) return;
    try {
      const existing = target.exercises.map((e, i) => ({
        exercise_id: e.exercise_id,
        order_index: i,
        superset_id: e.superset_id,
        rest_seconds: e.rest_seconds,
        notes: e.notes ?? null,
        sets: e.sets.map((s, j) => ({
          set_index: j,
          set_type: s.set_type,
          target_weight_kg: s.target_weight_kg,
          target_reps: s.target_reps,
          target_reps_min: s.target_reps_min ?? null,
          target_reps_max: s.target_reps_max ?? null,
          target_distance_km: s.target_distance_km ?? null,
          target_duration_seconds: s.target_duration_seconds ?? null,
          target_rpe: s.target_rpe,
        })),
      }));
      await apiPut(`/api/v1/routines/${targetId}`, {
        name: target.name,
        folder_id: target.folder_id ?? null,
        notes: target.notes ?? null,
        exercises: [...existing, toPayloadExercise(ex, existing.length)],
      });
      setExercises((prev) => prev.filter((_, i) => i !== idx));
      toast(`Moved to "${target.name}" — save to finish`, "success");
      void refetchRoutines();
      onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to move exercise", "error");
    }
  };

  const handleAddExercises = (list: Exercise[]) => {
    setExercises((prev) => {
      const base = Date.now();
      const added: DraftExercise[] = list.map((ex, i) => ({
        clientId: `draft-new-${base}-${prev.length + i}`,
        exercise_id: ex.id,
        exercise_slug: ex.slug,
        exercise_name: ex.name,
        primary_muscle: ex.primary_muscle,
        secondary_muscles: ex.secondary_muscles,
        equipment: ex.equipment,
        tracking_type: ex.tracking_type,
        order_index: prev.length + i,
        superset_id: null,
        rest_seconds: user?.default_rest_seconds ?? 90,
        notes: null,
        sets: [0, 1, 2].map((idx) => ({
          set_index: idx,
          set_type: "normal",
          target_weight_kg: null,
          target_reps: 10,
          target_rpe: null,
        })),
      }));
      return [...prev, ...added];
    });
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast("Please enter a routine name.", "error");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        folder_id: folderId || null,
        notes: notes.trim() || null,
        exercises: exercises.map((ex, i) => ({
          exercise_id: ex.exercise_id,
          order_index: i,
          superset_id: ex.superset_id,
          rest_seconds: ex.rest_seconds,
          notes: ex.notes?.trim() || null,
          sets: ex.sets.map((s, j) => ({
            set_index: j,
            set_type: s.set_type,
            target_weight_kg: s.target_weight_kg,
            target_reps: s.target_reps,
            target_reps_min: s.target_reps_min ?? null,
            target_reps_max: s.target_reps_max ?? null,
            target_distance_km: s.target_distance_km ?? null,
            target_duration_seconds: s.target_duration_seconds ?? null,
            target_rpe: s.target_rpe,
          })),
        })),
      };
      if (routine) {
        await apiPut(`/api/v1/routines/${routine.id}`, payload);
        toast("Routine updated!", "success");
      } else {
        await apiPost("/api/v1/routines", payload);
        toast("Routine created!", "success");
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save routine", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onOpenChange={onOpenChange}
        title={routine ? "Edit Routine" : "Create Routine"}
        description="Drag to reorder exercises, tap SS to link color-coded supersets."
        maxWidth="max-w-2xl"
        fullScreenMobile
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label>Routine Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Push Day A"
              />
            </div>
            <div>
              <Label>Folder</Label>
              <SelectNative value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                <option value="">No Folder (My Routines)</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </SelectNative>
            </div>
          </div>

          <div>
            <Label>Routine Notes (optional)</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Progression guidance, warm-up cues..."
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#a39a91] ">
                Exercises ({exercises.length})
              </span>
              <Button size="sm" variant="secondary" onClick={() => setPickerOpen(true)}>
                <Plus className="w-3.5 h-3.5" /> Add Exercise
              </Button>
            </div>

            {exercises.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-[#8a8178]">
                No exercises added yet. Tap "Add Exercise" to build your routine.
              </div>
            ) : (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={exercises.map((e) => e.clientId)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="space-y-3">
                    {exercises.map((ex, i) => (
                      <SortableExerciseCard
                        key={ex.clientId}
                        item={ex}
                        index={i}
                        unit={unit}
                        rpeMode={rpeMode}
                        onChange={(next) =>
                          setExercises((prev) => prev.map((p, idx) => (idx === i ? next : p)))
                        }
                        onRemove={() =>
                          setExercises((prev) => prev.filter((_, idx) => idx !== i))
                        }
                        onDuplicate={() =>
                          setExercises((prev) => {
                            const copy: DraftExercise = {
                              ...ex,
                              id: undefined,
                              clientId: `draft-dup-${Date.now()}-${i}`,
                              superset_id: null,
                              sets: ex.sets.map((s) => ({ ...s })),
                            } as DraftExercise;
                            const next = prev.slice();
                            next.splice(i + 1, 0, copy);
                            return next;
                          })
                        }
                        onMoveUp={i > 0 ? () => setExercises((prev) => arrayMove(prev, i, i - 1)) : null}
                        onMoveDown={
                          i < exercises.length - 1
                            ? () => setExercises((prev) => arrayMove(prev, i, i + 1))
                            : null
                        }
                        otherRoutines={otherRoutines}
                        onMoveToRoutine={(rid) => void handleMoveToRoutine(i, rid)}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-white/[0.08]">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : routine ? "Save Routine" : "Create Routine"}
            </Button>
          </div>
        </div>
      </Modal>

      <ExercisePickerModal
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        multiSelect
        onSelectMultiple={handleAddExercises}
        onInspectExercise={(ex) => setDetailExerciseId(ex.id)}
      />

      <ExerciseDetailModal
        exerciseId={detailExerciseId}
        onClose={() => setDetailExerciseId(null)}
      />
    </>
  );
}
