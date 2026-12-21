import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as Popover from "@radix-ui/react-popover";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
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
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeftRight,
  Award,
  BarChart2,
  Calculator,
  Check,
  ChevronDown,
  Dumbbell,
  Globe,
  GripVertical,
  Heart,
  Link2,
  Lock,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  Timer,
  Trash2,
  Watch,
  X,
} from "lucide-react";
import {
  SUPERSET_COLORS,
  formatDuration,
  formatWeight,
  rirToRpe,
  rpeToRir,
  toKg,
  type SetType,
} from "@anvil/shared";
import { useActiveWorkoutStore, type FinishResult } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { apiPatch, apiPut } from "../../lib/api";
import { useBackHandler } from "../../lib/back-navigation";
import { maybeAutoWriteWorkout } from "../../lib/health-connect";
import type { Exercise, WorkoutExercise } from "../../lib/types";
import { Badge, Button, Input, Label, Modal, SelectNative, Textarea, cn, useToast } from "../ui/primitives";
import { ExercisePickerModal } from "./ExercisePickerModal";
import { ExerciseThumbnail } from "./ExerciseMedia";
import { HeartRateTimelineChart } from "./HeartRateTimelineChart";
import { PlateCalculatorModal } from "./PlateCalculatorModal";
import { RestTimerBar } from "./RestTimerBar";

const REST_PRESETS = [0, 30, 60, 90, 120, 150, 180, 240, 300];

function formatRestLabel(secs: number): string {
  if (secs <= 0) return "Off";
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${m}m`;
  return `${m}m ${s}s`;
}

function getWorkingSetNumber(sets: WorkoutExercise["sets"], idx: number): number {
  let count = 0;
  for (let i = 0; i <= idx; i++) {
    if (sets[i].set_type !== "warmup") count++;
  }
  return Math.max(1, count);
}

function SortableActiveExercise({
  ex,
  exIndex,
  unit,
  rpeMode,
  tightTop,
  tightBottom,
  onSwap,
  onOpenPlateCalc,
  onOpenDetail,
}: {
  ex: WorkoutExercise;
  exIndex: number;
  unit: "kg" | "lb";
  rpeMode: "rpe" | "rir";
  tightTop: boolean;
  tightBottom: boolean;
  onSwap: () => void;
  onOpenPlateCalc: (weightUnitVal: number) => void;
  onOpenDetail: () => void;
}) {
  const {
    removeExercise,
    updateExerciseField,
    addSet,
    removeSet,
    updateSet,
    toggleSetComplete,
    startRestTimer,
  } = useActiveWorkoutStore();

  const [restOpen, setRestOpen] = useState(false);

  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: ex.clientId ?? ex.exercise_id + exIndex,
  });
  const style = { transform: CSS.Transform.toString(transform), transition };

  const hasSuperset = ex.superset_id !== null && ex.superset_id !== undefined;
  const ssColor = hasSuperset
    ? SUPERSET_COLORS[Math.abs(ex.superset_id!) % SUPERSET_COLORS.length]
    : undefined;

  const isDuration = ex.tracking_type === "duration";
  const isDistDur = ex.tracking_type === "distance_duration";
  const restSecs = ex.rest_seconds ?? 0;

  const suggestedPlateWeight = (() => {
    const lastWithWeight = [...ex.sets].reverse().find((s) => s.weight_kg !== null && s.weight_kg > 0);
    if (lastWithWeight?.weight_kg) return formatWeight(lastWithWeight.weight_kg, unit);
    const ghostWeight = ex.previous_sets.find((g) => g.weight_kg !== null && g.weight_kg > 0)?.weight_kg;
    if (ghostWeight) return formatWeight(ghostWeight, unit);
    return unit === "lb" ? 135 : 60;
  })();

  return (
    <div
      ref={setNodeRef}
      style={{
        ...style,
        borderLeftColor: ssColor,
        borderLeftWidth: ssColor ? 4 : 1,
      }}
      className={cn(
        "bg-[#121721] border border-white/[0.08] overflow-hidden",
        tightTop ? "rounded-t-lg" : "rounded-t-xl",
        tightBottom ? "rounded-b-lg" : "rounded-b-xl"
      )}
    >
      {/* Hevy-faithful Exercise Header */}
      <div className="px-3 pt-3 pb-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              aria-label="Drag to reorder exercise"
              className="p-0.5 text-[#4B5563] hover:text-white cursor-grab active:cursor-grabbing touch-none shrink-0"
              {...attributes}
              {...listeners}
            >
              <GripVertical className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenDetail}
              className="shrink-0 cursor-pointer"
              aria-label={`View ${ex.exercise_name} demo`}
            >
              <ExerciseThumbnail
                name={ex.exercise_name}
                imageUrls={ex.image_urls}
                className="w-9 h-9 rounded-lg"
              />
            </button>
            <button
              type="button"
              onClick={onOpenDetail}
              className="text-left min-w-0 cursor-pointer group flex-1"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[15px] font-semibold text-[#60A5FA] group-hover:text-[#93C5FD] truncate">
                  {ex.exercise_name}
                </span>
                {hasSuperset && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold text-white shrink-0 leading-none"
                    style={{ backgroundColor: ssColor }}
                  >
                    Superset {String.fromCharCode(65 + ex.superset_id!)}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-[#6B7280] capitalize truncate">
                {ex.primary_muscle.replace(/_/g, " ")} · {ex.equipment.replace(/_/g, " ")}
              </div>
            </button>
          </div>

          {/* Overflow Menu (⋮) */}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="Exercise options"
                className="h-9 w-9 flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                className="z-[70] min-w-[200px] rounded-xl bg-[#1A2230] border border-white/12 p-1.5 shadow-2xl text-xs text-[#E5E7EB]"
              >
                <DropdownMenu.Item
                  onSelect={onSwap}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-white/10"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[#60A5FA]" />
                  Replace Exercise
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() =>
                    updateExerciseField(exIndex, {
                      superset_id: !hasSuperset ? 0 : ex.superset_id! >= 3 ? null : ex.superset_id! + 1,
                    })
                  }
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-white/10"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#22D3EE]" />
                  {hasSuperset ? `Cycle Superset (${String.fromCharCode(65 + ex.superset_id!)} → next)` : "Add to Superset A"}
                </DropdownMenu.Item>
                {hasSuperset && (
                  <DropdownMenu.Item
                    onSelect={() => updateExerciseField(exIndex, { superset_id: null })}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-white/10"
                  >
                    <X className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    Remove from Superset
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item
                  onSelect={() => onOpenPlateCalc(suggestedPlateWeight)}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-white/10"
                >
                  <Calculator className="w-3.5 h-3.5 text-[#FBBF24]" />
                  Plate Calculator
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={onOpenDetail}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-white/10"
                >
                  <BarChart2 className="w-3.5 h-3.5 text-[#34D399]" />
                  Exercise History &amp; PRs
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-white/[0.08]" />
                <DropdownMenu.Item
                  onSelect={() => removeExercise(exIndex)}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none text-[#FB7185] hover:bg-[#F43F5E]/15"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Exercise
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        {/* Dedicated Exercise Notes Row */}
        <Input
          placeholder="Add notes here..."
          value={ex.notes ?? ""}
          onChange={(e) => updateExerciseField(exIndex, { notes: e.target.value })}
          className="h-8 text-xs bg-[#0B0E14] border-white/[0.06]"
        />

        {/* Hevy-style Rest Timer Pill Row */}
        <div className="flex items-center gap-2">
          <Popover.Root open={restOpen} onOpenChange={setRestOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium cursor-pointer transition-colors",
                  restSecs > 0
                    ? "bg-[#3B82F6]/15 text-[#60A5FA] hover:bg-[#3B82F6]/25"
                    : "bg-white/[0.05] text-[#9CA3AF] hover:text-white"
                )}
              >
                <Timer className="w-3.5 h-3.5" />
                Rest Timer: <span className="font-mono font-semibold">{formatRestLabel(restSecs)}</span>
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={6}
                className="z-[70] w-60 rounded-xl bg-[#1A2230] border border-white/12 p-3 shadow-2xl space-y-2.5"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  Auto-Rest Timer
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {REST_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        updateExerciseField(exIndex, { rest_seconds: s === 0 ? null : s });
                        setRestOpen(false);
                      }}
                      className={cn(
                        "py-1.5 rounded-lg font-mono text-xs font-semibold cursor-pointer transition-colors",
                        restSecs === s
                          ? "bg-[#2563EB] text-white"
                          : "bg-[#0B0E14] text-[#D1D5DB] hover:bg-white/10"
                      )}
                    >
                      {formatRestLabel(s)}
                    </button>
                  ))}
                </div>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          {restSecs > 0 && (
            <button
              type="button"
              onClick={() => startRestTimer(restSecs, ex.exercise_name)}
              className="inline-flex items-center gap-1 rounded-full bg-[#1A2230] hover:bg-[#243044] px-2.5 py-1 text-[11px] font-medium text-[#D1D5DB] cursor-pointer transition-colors"
              title="Start rest timer now"
            >
              <Play className="w-3 h-3 fill-current" />
              Start
            </button>
          )}
        </div>
      </div>

      {/* Sets Table */}
      <div className="px-2 pb-3 pt-1">
        <div className="grid grid-cols-[40px_1fr_76px_64px_50px_46px] gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#6B7280] px-1.5 pb-1.5 items-center">
          <span className="text-center">Set</span>
          <span>Prev</span>
          <span className="text-center">{isDistDur ? "KM" : unit.toUpperCase()}</span>
          <span className="text-center">{isDuration || isDistDur ? "SEC" : "REPS"}</span>
          <span className="text-center">{rpeMode.toUpperCase()}</span>
          <span className="text-center">
            <Check className="w-3.5 h-3.5 mx-auto" />
          </span>
        </div>

        <div className="space-y-1.5">
          {ex.sets.map((set, sIdx) => {
            const ghost = ex.previous_sets[sIdx];
            const workingNum = getWorkingSetNumber(ex.sets, sIdx);
            const typeBadge =
              set.set_type === "warmup"
                ? { text: "W", cls: "bg-[#F59E0B]/20 text-[#FBBF24]" }
                : set.set_type === "failure"
                ? { text: "F", cls: "bg-[#F43F5E]/20 text-[#FB7185]" }
                : set.set_type === "dropset"
                ? { text: "D", cls: "bg-[#06B6D4]/20 text-[#22D3EE]" }
                : { text: String(workingNum), cls: "bg-[#1A2230] text-[#E5E7EB]" };

            const ghostText = ghost
              ? isDuration
                ? `${ghost.duration_seconds ?? 0}s`
                : isDistDur
                ? `${ghost.distance_km ?? 0}km`
                : `${ghost.weight_kg !== null ? formatWeight(ghost.weight_kg, unit) : 0}×${ghost.reps ?? 0}`
              : "—";

            const weightVal =
              set.weight_kg !== null ? String(formatWeight(set.weight_kg, unit)) : "";
            const effortVal =
              set.rpe !== null
                ? String(rpeMode === "rir" ? rpeToRir(set.rpe) : set.rpe)
                : "";

            return (
              <div
                key={set.clientId ?? sIdx}
                className={cn(
                  "grid grid-cols-[40px_1fr_76px_64px_50px_46px] gap-1.5 items-center rounded-xl px-1.5 py-1 transition-colors",
                  set.is_completed ? "bg-[#10B981]/14" : "bg-transparent hover:bg-white/[0.02]"
                )}
              >
                {/* Hevy Set Type Popover (W / Normal / F / D / Remove Set) */}
                <Popover.Root>
                  <Popover.Trigger asChild>
                    <button
                      type="button"
                      title="Change set type or remove set"
                      className={cn(
                        "h-10 rounded-lg font-mono text-xs font-bold tabular-nums cursor-pointer active:scale-95 transition-transform",
                        typeBadge.cls
                      )}
                    >
                      {typeBadge.text}
                    </button>
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content
                      align="start"
                      sideOffset={6}
                      className="z-[70] w-48 rounded-xl bg-[#1A2230] border border-white/12 p-1.5 shadow-2xl text-xs"
                    >
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        Select Set Type
                      </div>
                      {(
                        [
                          { id: "warmup" as SetType, short: "W", label: "Warmup Set", cls: "text-[#FBBF24]" },
                          { id: "normal" as SetType, short: String(workingNum), label: "Normal Set", cls: "text-[#E5E7EB]" },
                          { id: "failure" as SetType, short: "F", label: "Failure Set", cls: "text-[#FB7185]" },
                          { id: "dropset" as SetType, short: "D", label: "Drop Set", cls: "text-[#22D3EE]" },
                        ]
                      ).map((opt) => (
                        <Popover.Close asChild key={opt.id}>
                          <button
                            type="button"
                            onClick={() => updateSet(exIndex, sIdx, { set_type: opt.id })}
                            className={cn(
                              "w-full flex items-center gap-2.5 rounded-lg px-2 py-2 text-left cursor-pointer hover:bg-white/10",
                              set.set_type === opt.id && "bg-white/[0.08]"
                            )}
                          >
                            <span className={cn("w-5 text-center font-mono font-bold", opt.cls)}>
                              {opt.short}
                            </span>
                            <span className="text-[#E5E7EB] flex-1">{opt.label}</span>
                            {set.set_type === opt.id && <Check className="w-3.5 h-3.5 text-[#34D399]" />}
                          </button>
                        </Popover.Close>
                      ))}
                      {ex.sets.length > 1 && (
                        <>
                          <div className="my-1 h-px bg-white/[0.08]" />
                          <Popover.Close asChild>
                            <button
                              type="button"
                              onClick={() => removeSet(exIndex, sIdx)}
                              className="w-full flex items-center gap-2.5 rounded-lg px-2 py-2 text-left text-[#FB7185] cursor-pointer hover:bg-[#F43F5E]/15"
                            >
                              <Trash2 className="w-3.5 h-3.5 ml-0.5" />
                              Remove Set
                            </button>
                          </Popover.Close>
                        </>
                      )}
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>

                {/* Previous ghost values (1-tap fill) */}
                <button
                  type="button"
                  disabled={!ghost}
                  onClick={() => {
                    if (!ghost) return;
                    updateSet(exIndex, sIdx, {
                      weight_kg: ghost.weight_kg,
                      reps: ghost.reps,
                      distance_km: ghost.distance_km,
                      duration_seconds: ghost.duration_seconds,
                    });
                  }}
                  className="text-left text-xs font-mono text-[#6B7280] hover:text-[#9CA3AF] truncate tabular-nums disabled:cursor-default cursor-pointer"
                  title={ghost ? "Tap to copy previous values" : undefined}
                >
                  {ghostText}
                </button>

                {/* Weight / Distance Input (clean, no overlapping icon) */}
                {isDistDur ? (
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    placeholder={ghost?.distance_km?.toString() ?? "0"}
                    value={set.distance_km ?? ""}
                    onChange={(e) =>
                      updateSet(exIndex, sIdx, {
                        distance_km: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className="h-10 text-center font-mono text-sm font-semibold tabular-nums px-1.5"
                  />
                ) : (
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    disabled={isDuration}
                    placeholder={
                      isDuration
                        ? "—"
                        : ghost?.weight_kg !== null && ghost?.weight_kg !== undefined
                        ? String(formatWeight(ghost.weight_kg, unit))
                        : "0"
                    }
                    value={weightVal}
                    onChange={(e) =>
                      updateSet(exIndex, sIdx, {
                        weight_kg:
                          e.target.value === "" ? null : toKg(parseFloat(e.target.value) || 0, unit),
                      })
                    }
                    className="h-10 text-center font-mono text-sm font-semibold tabular-nums px-1.5"
                  />
                )}

                {/* Reps / Duration Input */}
                {isDuration || isDistDur ? (
                  <Input
                    type="number"
                    inputMode="numeric"
                    placeholder={ghost?.duration_seconds?.toString() ?? "60"}
                    value={set.duration_seconds ?? ""}
                    onChange={(e) =>
                      updateSet(exIndex, sIdx, {
                        duration_seconds:
                          e.target.value === "" ? null : parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="h-10 text-center font-mono text-sm font-semibold tabular-nums px-1"
                  />
                ) : (
                  <Input
                    type="number"
                    inputMode="numeric"
                    placeholder={ghost?.reps?.toString() ?? "0"}
                    value={set.reps ?? ""}
                    onChange={(e) =>
                      updateSet(exIndex, sIdx, {
                        reps: e.target.value === "" ? null : parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="h-10 text-center font-mono text-sm font-semibold tabular-nums px-1"
                  />
                )}

                {/* RPE / RIR Select */}
                <SelectNative
                  value={effortVal}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateSet(exIndex, sIdx, {
                      rpe:
                        v === ""
                          ? null
                          : rpeMode === "rir"
                          ? rirToRpe(parseFloat(v))
                          : parseFloat(v),
                    });
                  }}
                  className="h-10 text-center font-mono text-xs px-0.5"
                >
                  <option value="">—</option>
                  {(rpeMode === "rpe"
                    ? [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]
                    : [4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5, 0]
                  ).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </SelectNative>

                {/* Complete Set Checkmark */}
                <button
                  type="button"
                  onClick={() => toggleSetComplete(exIndex, sIdx, true)}
                  aria-label="Complete set"
                  className={cn(
                    "h-10 w-10 mx-auto rounded-xl flex items-center justify-center transition-all active:scale-90 cursor-pointer",
                    set.is_completed
                      ? "bg-[#10B981] text-[#041A12] shadow-md shadow-[#10B981]/30"
                      : "bg-[#1A2230] text-[#9CA3AF] hover:bg-[#243044] hover:text-white"
                  )}
                >
                  <Check className="w-5 h-5 stroke-[2.5]" />
                </button>
              </div>
            );
          })}
        </div>

        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-full mt-2.5"
          onClick={() => addSet(exIndex)}
        >
          <Plus className="w-3.5 h-3.5" /> Add Set
        </Button>
      </div>
    </div>
  );
}

export function ActiveWorkoutSheet({
  onOpenExerciseDetail,
}: {
  onOpenExerciseDetail: (exerciseId: string) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const unit = user?.weight_unit ?? "kg";
  const rpeMode = user?.rpe_mode ?? "rpe";
  const defaultRest = user?.default_rest_seconds ?? 90;
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const {
    workout,
    sheetOpen,
    syncing,
    wearConnected,
    wearDeviceName,
    liveBpm,
    activeCaloriesKcal,
    heartRateSamples,
    closeSheet,
    updateMeta,
    addExercise,
    swapExercise,
    reorderExercises,
    finishWorkout,
    discardWorkout,
  } = useActiveWorkoutStore();

  const [elapsed, setElapsed] = useState(0);
  const [pickerMode, setPickerMode] = useState<{ open: boolean; swapIndex: number | null }>({
    open: false,
    swapIndex: null,
  });
  const [plateWeight, setPlateWeight] = useState<number | null>(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState("");
  const [saveDescription, setSaveDescription] = useState("");
  const [savePrivate, setSavePrivate] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishSummary, setFinishSummary] = useState<FinishResult | null>(null);
  const [updatingRoutine, setUpdatingRoutine] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [togglingPostVis, setTogglingPostVis] = useState(false);

  useBackHandler(
    Boolean(
      workout &&
        sheetOpen &&
        !saveModalOpen &&
        !finishSummary &&
        !confirmDiscard &&
        !pickerMode.open &&
        plateWeight === null
    ),
    () => {
      closeSheet();
      return true;
    }
  );

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    if (!workout) return;
    const tick = () => {
      setElapsed(Math.max(0, Math.floor((Date.now() - new Date(workout.start_time).getTime()) / 1000)));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [workout]);

  if (!workout && !finishSummary) return null;

  const totalVolumeKg = workout
    ? workout.exercises.reduce(
        (sum, ex) =>
          sum +
          ex.sets.reduce((sSum, s) => {
            if (!s.is_completed || s.set_type === "warmup") return sSum;
            return sSum + (s.weight_kg ?? 0) * (s.reps ?? 0);
          }, 0),
        0
      )
    : 0;
  const completedSets = workout
    ? workout.exercises.reduce((sum, ex) => sum + ex.sets.filter((s) => s.is_completed).length, 0)
    : 0;

  const handleDragEnd = (event: DragEndEvent) => {
    if (!workout) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = workout.exercises.findIndex((e, i) => (e.clientId ?? e.exercise_id + i) === active.id);
    const to = workout.exercises.findIndex((e, i) => (e.clientId ?? e.exercise_id + i) === over.id);
    if (from >= 0 && to >= 0) reorderExercises(from, to);
  };

  const handlePickExercise = async (ex: Exercise) => {
    if (pickerMode.swapIndex !== null) {
      await swapExercise(pickerMode.swapIndex, ex);
      toast(`Swapped to ${ex.name}`, "info");
    } else {
      await addExercise(ex, defaultRest);
    }
  };

  const handleOpenSaveModal = () => {
    if (!workout) return;
    setSaveTitle(workout.title);
    setSaveDescription(workout.description ?? "");
    setSavePrivate(Boolean(user?.is_private));
    setSaveModalOpen(true);
  };

  const handleConfirmSave = async () => {
    if (!workout) return;
    updateMeta({
      title: saveTitle.trim() || workout.title,
      description: saveDescription.trim() || undefined,
    });
    setFinishing(true);
    try {
      const result = await finishWorkout({ updateRoutine: false, isPrivate: savePrivate });
      setSaveModalOpen(false);
      setFinishSummary(result);
      void maybeAutoWriteWorkout({
        id: result.workout.id,
        title: result.workout.title,
        startTime: result.workout.start_time,
        endTime: result.workout.end_time ?? new Date().toISOString(),
        notes: result.workout.description,
      });
      queryClient.invalidateQueries({ queryKey: ["workouts"] });
      queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      queryClient.invalidateQueries({ queryKey: ["social-feed"] });
      toast(
        result.post_visibility === "private"
          ? "Workout saved privately"
          : "Workout saved & posted to feed!",
        "success"
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not finish workout", "error");
    } finally {
      setFinishing(false);
    }
  };

  const handleTogglePostVisibility = async () => {
    if (!finishSummary?.post_id) return;
    const nextVis = finishSummary.post_visibility === "private" ? "public" : "private";
    setTogglingPostVis(true);
    try {
      await apiPatch(`/api/v1/social/posts/${finishSummary.post_id}`, { visibility: nextVis });
      setFinishSummary({ ...finishSummary, post_visibility: nextVis });
      queryClient.invalidateQueries({ queryKey: ["social-feed"] });
      toast(nextVis === "private" ? "Workout set to private" : "Workout posted publicly!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update visibility", "error");
    } finally {
      setTogglingPostVis(false);
    }
  };

  const handleApplyRoutineSync = async () => {
    if (!finishSummary?.workout.routine_id) return;
    setUpdatingRoutine(true);
    try {
      const w = finishSummary.workout;
      await apiPut(`/api/v1/routines/${w.routine_id}`, {
        exercises: w.exercises.map((ex, i) => ({
          exercise_id: ex.exercise_id,
          order_index: i,
          superset_id: ex.superset_id,
          rest_seconds: ex.rest_seconds,
          notes: ex.notes,
          sets: ex.sets.map((s, j) => ({
            set_index: j,
            set_type: s.set_type,
            target_weight_kg: s.weight_kg,
            target_reps: s.reps,
            target_distance_km: s.distance_km,
            target_duration_seconds: s.duration_seconds,
            target_rpe: s.rpe,
          })),
        })),
      });
      setFinishSummary({ ...finishSummary, routine_updated: true });
      queryClient.invalidateQueries({ queryKey: ["routines"] });
      toast("Routine updated with today's values!", "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to update routine", "error");
    } finally {
      setUpdatingRoutine(false);
    }
  };

  return (
    <>
      {workout && sheetOpen && (
        <div className="fixed inset-0 h-[100dvh] z-50 bg-[#0B0E14] flex flex-col safe-pt safe-pb">
          <header className="border-b border-white/[0.08] bg-[#0F141E] px-4 py-3 shrink-0">
            <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
              <button
                onClick={closeSheet}
                className="flex items-center gap-1 text-sm text-[#9CA3AF] hover:text-white cursor-pointer"
                title="Minimize workout"
              >
                <ChevronDown className="w-5 h-5" />
                <span className="hidden sm:inline">Log Workout</span>
              </button>

              <input
                value={workout.title}
                onChange={(e) => updateMeta({ title: e.target.value })}
                className="bg-transparent text-center font-bold text-white text-sm sm:text-base focus:outline-none focus:ring-1 focus:ring-[#3B82F6]/40 rounded px-2 py-0.5 min-w-0 flex-1 max-w-xs"
              />

              <Button size="sm" onClick={handleOpenSaveModal} disabled={finishing}>
                {finishing ? "Saving..." : "Finish"}
              </Button>
            </div>

            <div className="max-w-3xl mx-auto flex items-center justify-center gap-4 sm:gap-8 mt-3 pt-2.5 border-t border-white/[0.06] text-center flex-wrap">
              <div>
                <div className="text-[10px] uppercase text-[#6B7280] font-medium">Duration</div>
                <div className="font-mono text-sm font-bold text-[#60A5FA] tabular-nums">
                  {formatDuration(elapsed)}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#6B7280] font-medium">Volume</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums">
                  {Math.round(formatWeight(totalVolumeKg, unit)).toLocaleString()} {unit}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase text-[#6B7280] font-medium">Sets</div>
                <div className="font-mono text-sm font-bold text-[#34D399] tabular-nums">
                  {completedSets} {syncing ? "· syncing" : ""}
                </div>
              </div>
              {(liveBpm || wearConnected) && (
                <div className="flex flex-col items-center">
                  <div className="text-[10px] uppercase text-[#6B7280] font-medium flex items-center gap-1">
                    <Watch className="w-2.5 h-2.5" /> Watch
                  </div>
                  <div className="inline-flex items-center gap-1 font-mono text-sm font-bold text-rose-400 tabular-nums">
                    <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500 animate-pulse" />
                    {liveBpm ? `${liveBpm}` : "—"}
                  </div>
                </div>
              )}
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-4">
            <div className="max-w-3xl mx-auto pb-8">
              <Input
                placeholder="Workout description (energy, sleep, pump)..."
                value={workout.description ?? ""}
                onChange={(e) => updateMeta({ description: e.target.value })}
                className="bg-[#121721] mb-4"
              />

              {workout.exercises.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 p-10 text-center space-y-2 mb-4">
                  <Dumbbell className="w-7 h-7 text-[#4B5563] mx-auto" />
                  <div className="text-sm font-medium text-white">Get started</div>
                  <div className="text-xs text-[#9CA3AF]">
                    Add an exercise to start logging sets.
                  </div>
                </div>
              ) : (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={workout.exercises.map((e, i) => e.clientId ?? e.exercise_id + i)}
                    strategy={verticalListSortingStrategy}
                  >
                    <div className="mb-4">
                      {workout.exercises.map((ex, i) => {
                        const prev = workout.exercises[i - 1];
                        const next = workout.exercises[i + 1];
                        const tightTop =
                          ex.superset_id !== null &&
                          ex.superset_id !== undefined &&
                          prev?.superset_id === ex.superset_id;
                        const tightBottom =
                          ex.superset_id !== null &&
                          ex.superset_id !== undefined &&
                          next?.superset_id === ex.superset_id;
                        return (
                          <div key={ex.clientId ?? ex.exercise_id + i} className={tightTop ? "mt-1.5" : i > 0 ? "mt-4" : ""}>
                            <SortableActiveExercise
                              ex={ex}
                              exIndex={i}
                              unit={unit}
                              rpeMode={rpeMode}
                              tightTop={tightTop}
                              tightBottom={tightBottom}
                              onSwap={() => setPickerMode({ open: true, swapIndex: i })}
                              onOpenPlateCalc={(val) => setPlateWeight(val)}
                              onOpenDetail={() => onOpenExerciseDetail(ex.exercise_id)}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </SortableContext>
                </DndContext>
              )}

              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={() => setPickerMode({ open: true, swapIndex: null })}
              >
                <Plus className="w-4 h-4" /> Add Exercise
              </Button>

              <div className="grid grid-cols-2 gap-2 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setPlateWeight(unit === "lb" ? 135 : 60)}
                >
                  <Calculator className="w-4 h-4" /> Plate Calc
                </Button>
                <Button variant="danger" onClick={() => setConfirmDiscard(true)}>
                  <X className="w-4 h-4" /> Discard Workout
                </Button>
              </div>
            </div>
          </div>

          <RestTimerBar />
        </div>
      )}

      <ExercisePickerModal
        open={pickerMode.open}
        onOpenChange={(open) => setPickerMode((p) => ({ ...p, open }))}
        title={pickerMode.swapIndex !== null ? "Replace Exercise" : "Add Exercise"}
        onSelect={handlePickExercise}
      />

      <PlateCalculatorModal
        open={plateWeight !== null}
        onOpenChange={(o) => !o && setPlateWeight(null)}
        initialWeight={plateWeight ?? (unit === "lb" ? 135 : 60)}
        unit={unit}
      />

      <Modal
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        title="Discard Workout?"
        description="This active workout draft and its logged sets will be deleted permanently."
        maxWidth="max-w-sm"
      >
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmDiscard(false)}>
            Keep Logging
          </Button>
          <Button
            variant="danger"
            onClick={async () => {
              await discardWorkout();
              setConfirmDiscard(false);
              toast("Workout discarded.", "info");
            }}
          >
            Discard
          </Button>
        </div>
      </Modal>

      {/* Save Workout Modal (Hevy-style finish screen with privacy switch) */}
      <Modal
        open={saveModalOpen}
        onOpenChange={(o) => !o && !finishing && setSaveModalOpen(false)}
        title="Save Workout"
        description="Review your workout details before saving and posting."
        maxWidth="max-w-md"
      >
        {workout && (
          <div className="space-y-4">
            <div>
              <Label>Workout Title</Label>
              <Input
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                placeholder="Workout title"
              />
            </div>

            <div>
              <Label>Description (optional)</Label>
              <Textarea
                rows={2}
                value={saveDescription}
                onChange={(e) => setSaveDescription(e.target.value)}
                placeholder="How did the session feel? Sleep, energy, pump..."
              />
            </div>

            {/* Live Stats Preview */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#0D1119] border border-white/[0.06] p-2.5">
                <div className="text-[10px] uppercase text-[#6B7280]">Time</div>
                <div className="font-mono text-sm font-bold text-[#60A5FA] tabular-nums">
                  {formatDuration(elapsed)}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1119] border border-white/[0.06] p-2.5">
                <div className="text-[10px] uppercase text-[#6B7280]">Volume</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums">
                  {Math.round(formatWeight(totalVolumeKg, unit)).toLocaleString()} {unit}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1119] border border-white/[0.06] p-2.5">
                <div className="text-[10px] uppercase text-[#6B7280]">Sets</div>
                <div className="font-mono text-sm font-bold text-[#34D399] tabular-nums">
                  {completedSets}
                </div>
              </div>
            </div>

            {heartRateSamples.length > 0 && (
              <div className="flex items-center justify-between rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 text-rose-300 font-semibold">
                  <Heart className="w-3.5 h-3.5 fill-rose-400 text-rose-400" />
                  {Math.round(
                    heartRateSamples.reduce((acc, s) => acc + s.bpm, 0) / heartRateSamples.length
                  )}{" "}
                  BPM avg recorded
                </span>
                <span className="text-[11px] text-[#9CA3AF]">
                  {heartRateSamples.length} samples
                  {activeCaloriesKcal > 0 ? ` · ${Math.round(activeCaloriesKcal)} kcal` : ""}
                  {wearDeviceName ? ` · ${wearDeviceName}` : ""}
                </span>
              </div>
            )}

            {/* Keep Workout Private Switch */}
            <label className="flex items-center justify-between gap-3 rounded-xl bg-[#0D1119] border border-white/[0.07] p-3 cursor-pointer">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                    savePrivate ? "bg-amber-500/15 text-amber-300" : "bg-[#1780EA]/15 text-[#60A5FA]"
                  )}
                >
                  {savePrivate ? <Lock className="w-4 h-4" /> : <Globe className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">Keep Workout Private</div>
                  <div className="text-[11px] text-[#6B7280]">
                    {savePrivate
                      ? "Only visible to you in your history & private feed."
                      : "Posts automatically to the social feed for likes & comments."}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={savePrivate}
                onClick={() => setSavePrivate((v) => !v)}
                className={cn(
                  "relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer",
                  savePrivate ? "bg-amber-500" : "bg-[#222B3D]"
                )}
              >
                <span
                  className={cn(
                    "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
                    savePrivate ? "translate-x-5" : "translate-x-0"
                  )}
                />
              </button>
            </label>

            <div className="flex gap-2 pt-1">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={finishing}
                onClick={() => setSaveModalOpen(false)}
              >
                Keep Logging
              </Button>
              <Button
                className="flex-1"
                disabled={finishing}
                onClick={() => void handleConfirmSave()}
              >
                {finishing ? "Saving..." : "Save Workout"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(finishSummary)}
        onOpenChange={(o) => !o && setFinishSummary(null)}
        title="Workout Complete! 🎉"
        description={finishSummary?.workout.title}
        maxWidth="max-w-md"
      >
        {finishSummary && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#0D1119] border border-white/[0.06] p-3">
                <div className="text-[10px] uppercase text-[#6B7280]">Duration</div>
                <div className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                  {formatDuration(finishSummary.workout.duration_seconds)}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1119] border border-white/[0.06] p-3">
                <div className="text-[10px] uppercase text-[#6B7280]">Volume</div>
                <div className="font-mono text-base font-bold text-white tabular-nums mt-0.5">
                  {Math.round(formatWeight(finishSummary.workout.total_volume_kg, unit)).toLocaleString()} {unit}
                </div>
              </div>
              <div className="rounded-xl bg-[#0D1119] border border-white/[0.06] p-3">
                <div className="text-[10px] uppercase text-[#6B7280]">Sets</div>
                <div className="font-mono text-base font-bold text-[#34D399] tabular-nums mt-0.5">
                  {finishSummary.workout.total_sets}
                </div>
              </div>
            </div>

            <HeartRateTimelineChart
              avgBpm={finishSummary.workout.avg_heart_rate_bpm}
              maxBpm={finishSummary.workout.max_heart_rate_bpm}
              minBpm={finishSummary.workout.min_heart_rate_bpm}
              activeCaloriesKcal={finishSummary.workout.active_calories_kcal}
              deviceName={finishSummary.workout.wear_device_name}
              startTime={finishSummary.workout.start_time}
              durationSeconds={finishSummary.workout.duration_seconds}
              samples={finishSummary.workout.heart_rate_samples}
              timeline={finishSummary.workout.exercise_timeline}
              compact
            />

            {finishSummary.new_prs.length > 0 && (
              <div className="rounded-xl bg-[#10B981]/10 border border-[#10B981]/25 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#34D399] uppercase">
                  <Award className="w-4 h-4" />
                  {finishSummary.new_prs.length} New Personal Record{finishSummary.new_prs.length > 1 ? "s" : ""}!
                </div>
                <div className="space-y-1.5">
                  {finishSummary.new_prs.map((pr) => (
                    <div key={pr.id} className="flex items-center justify-between text-xs">
                      <span className="text-white truncate pr-2">
                        {pr.exercise_name}{" "}
                        <span className="text-[#9CA3AF]">
                          ({pr.record_type.replace(/_/g, " ")})
                        </span>
                      </span>
                      <Badge tone="emerald">
                        {formatWeight(pr.value, unit)} {unit}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {finishSummary.routine_diff_detected && !finishSummary.routine_updated && (
              <div className="rounded-xl bg-[#3B82F6]/10 border border-[#3B82F6]/30 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <RefreshCw className="w-4 h-4 text-[#60A5FA]" />
                  Update routine with new values?
                </div>
                <ul className="text-xs text-[#9CA3AF] space-y-1 list-disc list-inside">
                  {finishSummary.routine_diff_summary.slice(0, 4).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
                <div className="flex gap-2 pt-1">
                  <Button
                    size="sm"
                    onClick={handleApplyRoutineSync}
                    disabled={updatingRoutine}
                    className="flex-1"
                  >
                    {updatingRoutine ? "Updating..." : "Update Routine"}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setFinishSummary({ ...finishSummary, routine_diff_detected: false })
                    }
                  >
                    Keep Original
                  </Button>
                </div>
              </div>
            )}

            {/* Auto-post status with 1-tap privacy toggle */}
            {finishSummary.post_id && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#0D1119] border border-white/[0.08] px-3.5 py-2.5">
                <div className="flex items-center gap-2 min-w-0 text-xs font-semibold text-white">
                  {finishSummary.post_visibility === "private" ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span>Saved Privately</span>
                    </>
                  ) : (
                    <>
                      <Globe className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                      <span>Posted to Feed</span>
                    </>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={togglingPostVis}
                  onClick={() => void handleTogglePostVisibility()}
                >
                  {finishSummary.post_visibility === "private" ? "Make Public" : "Make Private"}
                </Button>
              </div>
            )}

            <Button className="w-full" onClick={() => setFinishSummary(null)}>
              Done
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
