import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Dialog from "@radix-ui/react-dialog";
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
  Weight,
  NotebookPen,
  Minus,
  AlarmClock,
  ArrowLeft,
  ArrowLeftRight,
  Award,
  BarChart2,
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  Dumbbell,
  Globe,
  ImagePlus,
  MapPin,
  GripVertical,
  Heart,
  Link2,
  Lock,
  MoreVertical,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Timer,
  Trash2,
  Trophy,
  Volume2,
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
  type MuscleGroup,
  type SetType,
} from "@anvil/shared";
import { useActiveWorkoutStore, type FinishResult } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { apiGet, apiPatch, apiPut } from "../../lib/api";
import { resizePhotoDataUrl } from "../social/AvatarUploader";
import { haptic } from "../../lib/haptics";
import { isNativeAndroid } from "../../lib/platform";
import { detectLivePr } from "../../lib/personal-bests";
import { useBackHandler } from "../../lib/back-navigation";
import { maybeAutoWriteWorkout } from "../../lib/health-connect";
import type { Exercise, Routine, WorkoutExercise } from "../../lib/types";
import {
  Badge,
  Button,
  Toggle,
  Input,
  Label,
  Modal,
  SelectNative,
  Textarea,
  cn,
  useToast,
} from "../ui/primitives";
import { useWorkoutPrefs } from "../../lib/workout-prefs";
import { SetTypeSheet } from "./SetTypeSheet";
import { SwipeToDelete } from "./SwipeToDelete";
import { ExercisePickerModal } from "./ExercisePickerModal";
import { ExerciseThumbnail } from "./ExerciseMedia";
import { HeartRateTimelineChart } from "./HeartRateTimelineChart";
import { ProgressionChip } from "./ProgressionChip";
import { MiniMuscleSilhouette, MuscleMap } from "./MuscleMap";
import { LoadedBar } from "./LoadedBar";
import { StartingWeightModal } from "./StartingWeightModal";
import { isBar, loadView, useExerciseLoads } from "../../lib/exercise-load";
import { findCurrentSet } from "../../lib/current-set";
import { PlateCalculatorModal } from "./PlateCalculatorModal";
import { PrCelebrationHost, usePrCelebration } from "./PrCelebration";
import { RestTimerBar } from "./RestTimerBar";

const REST_PRESETS = [0, 30, 60, 90, 120, 150, 180, 240, 300];
function formatRestLabel(secs: number): string {
  if (secs <= 0) return "Off";
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${m}min`;
  return `${m}min ${s}s`;
}

function getWorkingSetNumber(sets: WorkoutExercise["sets"], idx: number): number {
  let count = 0;
  for (let i = 0; i <= idx; i++) {
    if (sets[i].set_type !== "warmup") count++;
  }
  return Math.max(1, count);
}

/** Multi-line text field that grows with its content, so long notes stay readable. */
function AutoGrowTextarea({
  value,
  onChange,
  placeholder,
  className,
  onBlur,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
      onBlur={onBlur}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.preventDefault();
      }}
      enterKeyHint="done"
      className={cn("block w-full resize-none overflow-hidden", className)}
    />
  );
}

/** The routine's own note for this exercise. Read-only here and never part of the post. */
function RoutineCue({ exerciseId }: { exerciseId: string }) {
  const routineId = useActiveWorkoutStore((s) => s.workout?.routine_id ?? null);
  const { data } = useQuery({
    queryKey: ["routines", false],
    queryFn: () => apiGet<{ routines: Routine[] }>("/api/v1/routines"),
    staleTime: 60_000,
    enabled: routineId !== null,
  });
  const cue = data?.routines
    .find((r) => r.id === routineId)
    ?.exercises.find((e) => e.exercise_id === exerciseId)
    ?.notes?.trim();
  if (!cue) return null;
  return <p className="text-sm leading-snug text-ink-soft whitespace-pre-line">{cue}</p>;
}

/** A note only you can see. It is pinned to the exercise and shows up every time you do it. */
function PrivateExerciseNote({ exerciseId, open }: { exerciseId: string; open: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery({
    queryKey: ["exercise-notes"],
    queryFn: () => apiGet<{ notes: Record<string, string> }>("/api/v1/exercises/notes"),
    staleTime: 5 * 60_000,
  });
  const saved = data?.notes[exerciseId] ?? "";
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? saved;

  const commit = async () => {
    if (draft === null || draft.trim() === saved.trim()) {
      setDraft(null);
      return;
    }
    const note = draft.trim();
    try {
      await apiPut(`/api/v1/exercises/${exerciseId}/note`, { note });
      queryClient.setQueryData<{ notes: Record<string, string> }>(["exercise-notes"], (old) => {
        const notes = { ...(old?.notes ?? {}) };
        if (note) notes[exerciseId] = note;
        else delete notes[exerciseId];
        return { notes };
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save your note", "error");
    } finally {
      setDraft(null);
    }
  };

  if (!open && !saved && draft === null) return null;

  return (
    <div className="relative">
      <AutoGrowTextarea
        placeholder="Private note (only you see it, shown every time)..."
        value={value}
        onChange={(v) => setDraft(v)}
        onBlur={() => void commit()}
        className="min-h-8 rounded-xl border border-dashed border-ink/10 bg-well px-3 py-2 pr-8 text-xs leading-snug text-ink placeholder-ink-faint focus:outline-none focus:ring-1 focus:ring-ink/40"
      />
      <Lock className="pointer-events-none absolute right-2.5 top-2.5 h-3 w-3 text-ink-faint" />
    </div>
  );
}

/** Logged values read as plain text but stay editable. */
const doneInput = "!bg-transparent !border-transparent";

/** Big − value + control for the set you are about to do. */
function Stepper({
  label,
  value,
  placeholder,
  step,
  fallback,
  decimal,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  step: number;
  /** What +/− counts from while the field is still empty (last time's value). */
  fallback: number;
  decimal?: boolean;
  onChange: (v: number | null) => void;
}) {
  const bump = (dir: 1 | -1) => {
    haptic("tap");
    const from = value === "" ? fallback : parseFloat(value) || 0;
    onChange(Math.max(0, Math.round((from + dir * step) * 100) / 100));
  };
  const btn =
    "h-14 w-12 shrink-0 flex items-center justify-center rounded-lg text-ink cursor-pointer active:bg-raised-hover";
  return (
    <div className="min-w-0">
      <div className="mb-1 text-center text-xs text-ink-muted">{label}</div>
      <div className="flex items-center rounded-lg bg-well">
        <button type="button" aria-label={`Less ${label}`} onClick={() => bump(-1)} className={btn}>
          <Minus className="w-5 h-5" />
        </button>
        <input
          type="number"
          step="any"
          inputMode={decimal ? "decimal" : "numeric"}
          aria-label={label}
          value={value}
          placeholder={placeholder}
          onFocus={(e) => e.target.select()}
          onChange={(e) =>
            onChange(e.target.value === "" ? null : decimal ? parseFloat(e.target.value) || 0 : parseInt(e.target.value, 10) || 0)
          }
          className="h-14 w-full min-w-0 bg-transparent text-center font-stat text-3xl font-bold text-ink placeholder-ink-faint focus:outline-none"
        />
        <button type="button" aria-label={`More ${label}`} onClick={() => bump(1)} className={btn}>
          <Plus className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

function SortableActiveExercise({
  ex,
  exIndex,
  unit,
  rpeMode,
  showRpe,
  showPlateCalc,
  tightTop,
  tightBottom,
  liveSetIndex,
  onSwap,
  onOpenPlateCalc,
  onOpenDetail,
}: {
  ex: WorkoutExercise;
  exIndex: number;
  unit: "kg" | "lb";
  rpeMode: "rpe" | "rir";
  showRpe: boolean;
  showPlateCalc: boolean;
  tightTop: boolean;
  tightBottom: boolean;
  /** Index of the set being done right now, if it is in this exercise. */
  liveSetIndex: number | null;
  onSwap: () => void;
  onOpenPlateCalc: (weightUnitVal: number) => void;
  onOpenDetail: () => void;
}) {
  const {
    removeExercise,
    updateExerciseField,
    addSet,
    removeSet,
    restoreSet,
    updateSet,
    toggleSetComplete,
    startRestTimer,
  } = useActiveWorkoutStore();

  const { toast } = useToast();
  const savedLoad = useExerciseLoads()[ex.exercise_id];
  const load = loadView(ex.tracking_type === "weight_reps" ? savedLoad : undefined, ex.equipment, unit);
  const [loadOpen, setLoadOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [restOpen, setRestOpen] = useState(false);
  const [typeSheetFor, setTypeSheetFor] = useState<number | null>(null);
  const [prSets, setPrSets] = useState<Record<string, string>>({});
  const celebrate = usePrCelebration((st) => st.celebrate);

  const { data: bestsData } = useQuery({
    queryKey: ["exercise-detail", ex.exercise_id],
    queryFn: () =>
      apiGet<{
        exercise: Exercise;
        personal_records: Record<string, { value: number; achieved_at: string }>;
      }>(`/api/v1/exercises/${ex.exercise_id}`),
    staleTime: 5 * 60_000,
    enabled: ex.tracking_type === "weight_reps" || ex.tracking_type === "bodyweight_reps",
  });

  const handleToggleComplete = (sIdx: number) => {
    const set = ex.sets[sIdx];
    const completing = !set.is_completed;
    // Nothing added is still the machine's own weight
    if (completing && load.adds && set.weight_kg === null && ex.previous_sets[sIdx]?.weight_kg == null) {
      updateSet(exIndex, sIdx, { weight_kg: load.toTotalKg(0) });
    }
    toggleSetComplete(exIndex, sIdx, true);
    if (!completing) {
      haptic("tap");
      return;
    }
    const hit = detectLivePr(ex.sets, sIdx, bestsData?.personal_records, ex.previous_sets[sIdx]);
    if (hit) {
      haptic("pr");
      const shown = hit.kind === "best_set_volume" ? `${Math.round(hit.value)} ${unit === "lb" ? "lb" : "kg"}·reps` : `${formatWeight(hit.value, unit)} ${unit}`;
      celebrate("New personal record", `${ex.exercise_name} · ${hit.label} ${shown}`);
      setPrSets((prev) => ({ ...prev, [set.clientId ?? String(sIdx)]: hit.label }));
    } else {
      haptic("success");
    }
  };

  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({
    id: ex.clientId ?? ex.exercise_id + exIndex,
  });
  const style = { transform: CSS.Translate.toString(transform), transition };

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

  const gridCols = showRpe
    ? "grid-cols-[34px_minmax(0,1fr)_62px_52px_50px_44px]"
    : "grid-cols-[36px_minmax(0,1fr)_74px_62px_46px]";

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "bg-surface overflow-hidden",
        tightTop ? "rounded-t-lg" : "rounded-t-2xl",
        tightBottom ? "rounded-b-lg" : "rounded-b-2xl"
      )}
    >
      {/* Exercise header */}
      <div className="px-3 pt-3 pb-2 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              aria-label="Drag to reorder exercise"
              className="p-0.5 text-ink-faint hover:text-ink cursor-grab active:cursor-grabbing touch-none shrink-0"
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
                className="w-10 h-10"
              />
            </button>
            <button
              type="button"
              onClick={onOpenDetail}
              className="text-left min-w-0 cursor-pointer group flex-1"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-base font-bold leading-snug text-ink group-hover:text-ink line-clamp-2">
                  {ex.exercise_name}
                </span>
                {hasSuperset && (
                  <span
                    className="px-1.5 py-0.5 rounded text-xs font-bold text-black shrink-0 leading-none"
                    style={{ backgroundColor: ssColor }}
                  >
                    Superset {String.fromCharCode(65 + ex.superset_id!)}
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-sm text-ink-muted capitalize truncate">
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
                className="h-9 w-9 flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-ink/[0.06] cursor-pointer shrink-0"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="end"
                sideOffset={6}
                className="z-[70] min-w-[200px] rounded-xl bg-raised border border-ink/12 p-1.5 shadow-2xl text-xs text-ink"
              >
                <DropdownMenu.Item
                  onSelect={onSwap}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-ink/10"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-ink" />
                  Replace Exercise
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  onSelect={() =>
                    updateExerciseField(exIndex, {
                      superset_id: !hasSuperset ? 0 : ex.superset_id! >= 3 ? null : ex.superset_id! + 1,
                    })
                  }
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-ink/10"
                >
                  <Link2 className="w-3.5 h-3.5 text-water" />
                  {hasSuperset ? `Cycle Superset (${String.fromCharCode(65 + ex.superset_id!)} → next)` : "Add to Superset A"}
                </DropdownMenu.Item>
                {hasSuperset && (
                  <DropdownMenu.Item
                    onSelect={() => updateExerciseField(exIndex, { superset_id: null })}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-ink/10"
                  >
                    <X className="w-3.5 h-3.5 text-ink-muted" />
                    Remove from Superset
                  </DropdownMenu.Item>
                )}
                {ex.tracking_type === "weight_reps" && (
                  <DropdownMenu.Item
                    onSelect={() => setLoadOpen(true)}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-ink/10"
                  >
                    <Weight className="w-3.5 h-3.5 text-ink" />
                    {isBar(ex.equipment) ? "Bar weight" : "Starting weight"}
                    {savedLoad && savedLoad.start_weight_kg > 0 ? ` (${load.start} ${unit})` : ""}
                  </DropdownMenu.Item>
                )}
                {showPlateCalc && (
                  <DropdownMenu.Item
                    onSelect={() => onOpenPlateCalc(suggestedPlateWeight)}
                    className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-ink/10"
                  >
                    <Calculator className="w-3.5 h-3.5 text-warning" />
                    Plate Calculator
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Item
                  onSelect={onOpenDetail}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none hover:bg-ink/10"
                >
                  <BarChart2 className="w-3.5 h-3.5 text-success" />
                  Exercise History &amp; PRs
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-ink/[0.08]" />
                <DropdownMenu.Item
                  onSelect={() => removeExercise(exIndex)}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 cursor-pointer outline-none text-danger hover:bg-danger/15"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove Exercise
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        {loadOpen && (
          <StartingWeightModal
            ex={ex}
            saved={savedLoad}
            hasHistory={
              ex.previous_sets.some((s) => s.weight_kg !== null) ||
              Object.keys(bestsData?.personal_records ?? {}).length > 0
            }
            unit={unit}
            onClose={() => setLoadOpen(false)}
          />
        )}

        <RoutineCue exerciseId={ex.exercise_id} />

        {/* Rest timer pill row */}
        <div className="flex items-center gap-2">
          <Popover.Root open={restOpen} onOpenChange={setRestOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium cursor-pointer transition-colors",
                  restSecs > 0
                    ? "bg-ink/10 text-ink hover:bg-ink/15"
                    : "bg-raised text-ink-muted hover:text-ink"
                )}
              >
                <Timer className="w-3.5 h-3.5" />
                Rest <span className="font-semibold tabular-nums">{formatRestLabel(restSecs)}</span>
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={6}
                className="z-[70] w-60 rounded-xl bg-raised border border-ink/12 p-3 shadow-2xl space-y-2.5"
              >
                <div className="text-xs font-semibold text-ink-muted">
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
                          ? "bg-primary text-on-primary"
                          : "bg-canvas text-ink-soft hover:bg-ink/10"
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
              className="inline-flex items-center gap-1 rounded-full bg-raised hover:bg-raised-hover px-2.5 py-1 text-xs font-medium text-ink-soft cursor-pointer transition-colors"
              title="Start rest timer now"
            >
              <Play className="w-3 h-3 fill-current" />
              Start
            </button>
          )}

          <button
            type="button"
            onClick={() => setNotesOpen((v) => !v)}
            aria-expanded={notesOpen}
            className="ml-auto inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
          >
            <NotebookPen className="w-3.5 h-3.5" />
            Notes
          </button>
        </div>

        {/* Shared note: appears on your post, so everyone who can see the workout can read it. */}
        {(notesOpen || ex.notes) && (
          <AutoGrowTextarea
            placeholder="Note for this workout (visible on your post)..."
            value={ex.notes ?? ""}
            onChange={(v) => {
              setNotesOpen(true);
              updateExerciseField(exIndex, { notes: v });
            }}
            className="min-h-8 rounded-lg bg-well px-3 py-2 text-xs leading-snug text-ink placeholder-ink-faint focus:outline-none focus:ring-1 focus:ring-ink/40"
          />
        )}
        <PrivateExerciseNote exerciseId={ex.exercise_id} open={notesOpen} />
      </div>

      <ProgressionChip ex={ex} exIndex={exIndex} unit={unit} load={load} />

      {/* Sets Table */}
      <div className="px-2 pb-3 pt-1">
        <div
          className={cn(
            "grid gap-1.5 text-xs font-semibold text-ink-muted px-1.5 pb-1.5 items-center",
            gridCols
          )}
        >
          <span className="text-center">Set</span>
          <span>Last</span>
          <span className="text-center">{isDistDur ? "km" : load.adds ? `+${unit}` : unit}</span>
          <span className="text-center">{isDuration || isDistDur ? "sec" : "reps"}</span>
          {showRpe && <span className="text-center">{rpeMode.toUpperCase()}</span>}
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
                ? { text: "W", cls: "bg-warning/20 text-warning" }
                : set.set_type === "failure"
                ? { text: "F", cls: "bg-danger/20 text-danger" }
                : set.set_type === "dropset"
                ? { text: "D", cls: "bg-water/20 text-water" }
                : { text: String(workingNum), cls: "bg-raised text-ink" };

            const ghostText = ghost
              ? isDuration
                ? `${ghost.duration_seconds ?? 0}s`
                : isDistDur
                ? `${ghost.distance_km ?? 0}km`
                : `${ghost.weight_kg !== null ? `${load.adds ? "+" : ""}${load.show(ghost.weight_kg)}` : 0}×${ghost.reps ?? 0}`
              : "—";

            const weightVal =
              set.weight_kg !== null ? String(load.show(set.weight_kg)) : "";
            const effortVal =
              set.rpe !== null
                ? String(rpeMode === "rir" ? rpeToRir(set.rpe) : set.rpe)
                : "";

            const typeSheet = (
                <SetTypeSheet
                  open={typeSheetFor === sIdx}
                  current={set.set_type}
                  workingNumber={workingNum}
                  canRemove={ex.sets.length > 1}
                  onSelect={(t) => updateSet(exIndex, sIdx, { set_type: t })}
                  onRemove={() => removeSet(exIndex, sIdx)}
                  onClose={() => setTypeSheetFor(null)}
                />
            );
            const typeButton = (
              <>
                <button
                  type="button"
                  title="Change set type or remove set"
                  onClick={() => setTypeSheetFor(sIdx)}
                  className={cn(
                    "h-11 rounded-lg text-sm font-bold tabular-nums cursor-pointer active:scale-95 transition-transform",
                    typeBadge.cls,
                    set.is_completed && "!bg-transparent"
                  )}
                >
                  {typeBadge.text}
                </button>
                {typeSheet}
              </>
            );
            const effortSelect = showRpe ? (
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
                    className={cn("h-11 text-center text-sm font-semibold px-0.5", set.is_completed && doneInput)}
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
            ) : null;

            if (sIdx === liveSetIndex && !isDuration && !isDistDur) {
              const ghostWeight = ghost?.weight_kg != null ? load.show(ghost.weight_kg) : null;
              const typed = weightVal === "" ? ghostWeight ?? (load.adds ? 0 : null) : parseFloat(weightVal);
              const total = typed === null ? null : Math.round((typed + (load.adds ? load.start : 0)) * 100) / 100;
              return (
                <div key={set.clientId ?? sIdx} data-live-set className="scroll-my-3 rounded-lg bg-raised border-l-4 border-accent p-3 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        title="Change set type or remove set"
                        onClick={() => setTypeSheetFor(sIdx)}
                        className="inline-flex items-center gap-1 font-display text-2xl font-bold text-ink cursor-pointer"
                      >
                        {set.set_type === "warmup"
                          ? "Warm-up"
                          : `${set.set_type === "failure" ? "Failure set" : set.set_type === "dropset" ? "Drop set" : "Set"} ${workingNum}`}
                        <ChevronDown className="w-4 h-4 text-ink-muted" />
                      </button>
                      {typeSheet}
                      {ghost && <div className="text-sm text-ink-muted tabular-nums">Last time {ghostText}</div>}
                    </div>
                    {showRpe && (
                      <label className="flex items-center gap-2 text-xs text-ink-muted">
                        {rpeMode.toUpperCase()}
                        <span className="w-16">{effortSelect}</span>
                      </label>
                    )}
                  </div>
                  {load.sides > 0 && total !== null && (
                    <LoadedBar weight={total} unit={unit} bar={load.start} sides={load.sides === 1 ? 1 : 2} shaft={isBar(ex.equipment)} />
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Stepper
                      label={load.adds ? `${unit} added` : unit}
                      decimal
                      value={weightVal}
                      placeholder={ghostWeight !== null ? String(ghostWeight) : "0"}
                      fallback={ghostWeight ?? 0}
                      step={unit === "lb" ? 5 : 2.5}
                      onChange={(v) => updateSet(exIndex, sIdx, { weight_kg: v === null ? null : load.toTotalKg(v) })}
                    />
                    <Stepper
                      label="reps"
                      value={set.reps === null ? "" : String(set.reps)}
                      placeholder={ghost?.reps?.toString() ?? "0"}
                      fallback={ghost?.reps ?? 0}
                      step={1}
                      onChange={(v) => updateSet(exIndex, sIdx, { reps: v })}
                    />
                  </div>
                  {load.adds && total !== null && (
                    <button
                      type="button"
                      onClick={() => setLoadOpen(true)}
                      className="block w-full text-center text-sm text-ink-soft tabular-nums cursor-pointer"
                    >
                      + {load.start} {unit} starting weight = <span className="font-bold text-ink">{total} {unit}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleToggleComplete(sIdx)}
                    aria-label="Complete set"
                    className="h-14 w-full rounded-xl bg-primary text-on-primary font-display text-xl font-bold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99]"
                  >
                    <Check className="w-5 h-5 stroke-[3]" /> Done
                  </button>
                </div>
              );
            }

            return (
              <SwipeToDelete
                key={set.clientId ?? sIdx}
                disabled={ex.sets.length <= 1}
                onDelete={() => {
                  const removed = ex.sets[sIdx];
                  removeSet(exIndex, sIdx);
                  toast("Set removed", "info", { label: "Undo", onClick: () => restoreSet(exIndex, sIdx, removed) });
                }}
              >
              <div
                className={cn(
                  "grid gap-1.5 items-center rounded-md px-1.5 transition-colors",
                  gridCols,
                  set.is_completed ? "py-0 set-flash" : "py-1.5 hover:bg-ink/[0.02]"
                )}
              >
                {typeButton}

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
                  className="text-left text-sm font-medium text-ink-faint hover:text-ink-soft truncate tabular-nums disabled:cursor-default cursor-pointer"
                  title={ghost ? "Tap to copy previous values" : undefined}
                >
                  {ghostText}
                </button>

                {/* Weight / Distance Input */}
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
                    className={cn("h-11 text-center text-base font-bold tabular-nums px-1", set.is_completed && doneInput)}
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
                        ? String(load.show(ghost.weight_kg))
                        : "0"
                    }
                    value={weightVal}
                    onChange={(e) =>
                      updateSet(exIndex, sIdx, {
                        weight_kg:
                          e.target.value === "" ? null : load.toTotalKg(parseFloat(e.target.value) || 0),
                      })
                    }
                    className={cn("h-11 text-center text-base font-bold tabular-nums px-1", set.is_completed && doneInput)}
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
                    className={cn("h-11 text-center text-base font-bold tabular-nums px-1", set.is_completed && doneInput)}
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
                    className={cn("h-11 text-center text-base font-bold tabular-nums px-1", set.is_completed && doneInput)}
                  />
                )}

                {/* RPE / RIR Select */}
                {effortSelect}

                {/* Complete Set Checkmark */}
                <button
                  type="button"
                  onClick={() => handleToggleComplete(sIdx)}
                  aria-label={set.is_completed ? "Mark set incomplete" : "Complete set"}
                  aria-pressed={set.is_completed}
                  className={cn(
                    "h-11 w-11 mx-auto rounded-xl flex items-center justify-center transition-colors active:scale-90 cursor-pointer",
                    set.is_completed
                      ? "text-success animate-check-pop"
                      : "bg-raised text-ink-muted hover:bg-raised-hover hover:text-ink"
                  )}
                >
                  {prSets[set.clientId ?? String(sIdx)] && set.is_completed ? (
                    <Trophy className="w-5 h-5" aria-label="Personal record" />
                  ) : (
                    <Check className="w-5 h-5 stroke-[2.5]" />
                  )}
                </button>
              </div>
              </SwipeToDelete>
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
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const unit = user?.weight_unit ?? "kg";
  const rpeMode = user?.rpe_mode ?? "rpe";
  const defaultRest = user?.default_rest_seconds ?? 90;
  const soundEnabled = user?.rest_timer_sound ?? true;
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
    startRestTimer,
    finishWorkout,
    discardWorkout,
  } = useActiveWorkoutStore();

  const [elapsed, setElapsed] = useState(0);
  const [pickerMode, setPickerMode] = useState<{ open: boolean; swapIndex: number | null }>({
    open: false,
    swapIndex: null,
  });
  const [plateWeight, setPlateWeight] = useState<number | null>(null);
  const [muscleSheetOpen, setMuscleSheetOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [restPickerExpanded, setRestPickerExpanded] = useState(false);
  const { prefs, update: updatePref } = useWorkoutPrefs();
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState("");
  const [saveDescription, setSaveDescription] = useState("");
  const [savePrivate, setSavePrivate] = useState(false);
  const [saveGym, setSaveGym] = useState("");
  const [saveGymAdding, setSaveGymAdding] = useState(false);
  const [saveGymDraft, setSaveGymDraft] = useState("");
  const [savePhoto, setSavePhoto] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [finishing, setFinishing] = useState(false);
  const [finishSummary, setFinishSummary] = useState<FinishResult | null>(null);
  const [updatingRoutine, setUpdatingRoutine] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [togglingPostVis, setTogglingPostVis] = useState(false);

  const live = workout ? findCurrentSet(workout.exercises) : null;
  const resting = useActiveWorkoutStore((s) => s.restTimer !== null);
  const liveKey = live ? `${live.exerciseIndex}:${live.setIndex}` : null;

  // Keep the set you are about to do in view, on opening and after each completed set
  useEffect(() => {
    if (!sheetOpen || !liveKey) return;
    const t = window.setTimeout(() => {
      const el =
        document.querySelector<HTMLElement>("[data-live-set]") ??
        document.querySelector<HTMLElement>(`[data-ex-index="${liveKey.split(":")[0]}"]`);
      el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 350);
    return () => window.clearTimeout(t);
  }, [sheetOpen, liveKey, resting]);

  // Screen Wake Lock while workout sheet is open & enabled
  useEffect(() => {
    if (!workout || !sheetOpen || !prefs.keepAwake) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    const acquire = async () => {
      try {
        if (nav.wakeLock && !cancelled) {
          sentinel = await nav.wakeLock.request("screen");
        }
      } catch {
        // unsupported or denied — ignore gracefully
      }
    };
    void acquire();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, [workout, sheetOpen, prefs.keepAwake]);

  useBackHandler(
    Boolean(
      workout &&
        sheetOpen &&
        !saveModalOpen &&
        !finishSummary &&
        !confirmDiscard &&
        !pickerMode.open &&
        !muscleSheetOpen &&
        !settingsOpen &&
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

  const activeMuscles = useMemo(() => {
    const map: Partial<Record<MuscleGroup, number>> = {};
    if (!workout) return map;
    for (const ex of workout.exercises) {
      const weight = Math.max(1, ex.sets.filter((s) => s.is_completed).length);
      map[ex.primary_muscle] = (map[ex.primary_muscle] ?? 0) + weight * 2;
      for (const sec of ex.secondary_muscles ?? []) {
        if (sec && sec !== ex.primary_muscle) {
          map[sec] = (map[sec] ?? 0) + weight;
        }
      }
    }
    return map;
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

  const handlePickMultipleExercises = async (list: Exercise[]) => {
    for (const ex of list) {
      await addExercise(ex, defaultRest);
    }
  };

  const handleToggleSound = async (next: boolean) => {
    try {
      await updatePreferences({ rest_timer_sound: next });
    } catch {
      toast("Could not update sound preference", "error");
    }
  };

  const handleSetDefaultRest = async (secs: number) => {
    try {
      await updatePreferences({ default_rest_seconds: secs });
      toast(`Default rest timer: ${formatRestLabel(secs)}`, "info");
    } catch {
      toast("Could not update default rest timer", "error");
    }
  };

  const handleOpenSaveModal = () => {
    if (!workout) return;
    setSaveTitle(workout.title);
    setSaveDescription(workout.description ?? "");
    setSavePrivate(Boolean(user?.is_private));
    setSaveGym(user?.default_gym ?? "");
    setSaveGymAdding(false);
    setSaveGymDraft("");
    setSavePhoto(null);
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
      const gym = saveGym.trim() || null;
      const result = await finishWorkout({
        updateRoutine: false,
        isPrivate: savePrivate,
        gym,
        photoUrl: savePhoto,
      });
      setSaveModalOpen(false);
      if (gym && gym !== (user?.default_gym ?? null)) {
        const known = user?.gyms ?? [];
        void updatePreferences({
          default_gym: gym,
          gyms: known.includes(gym) ? known : [...known, gym],
        }).catch(() => {});
      }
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
      if (result.hevy?.status === "synced") {
        toast(result.hevy.error ?? "Also logged in Hevy", result.hevy.error ? "info" : "success");
      } else if (result.hevy?.status === "skipped" && result.hevy.reason === "no_sets") {
        toast("Not sent to Hevy: it needs at least one completed set.", "info");
      } else if (result.hevy?.status === "failed") {
        toast(`Saved, but Hevy crosspost failed: ${result.hevy.error ?? "unknown error"}. Retry from History.`, "error");
      }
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
      // Keep the routine's own cues and rep ranges; only today's structure and numbers change.
      const { routines } = await apiGet<{ routines: Routine[] }>("/api/v1/routines?include_archived=true");
      const before = [...(routines.find((r) => r.id === w.routine_id)?.exercises ?? [])];
      const takeOld = (exerciseId: string) => {
        const i = before.findIndex((e) => e.exercise_id === exerciseId);
        return i < 0 ? undefined : before.splice(i, 1)[0];
      };
      const items = w.exercises.map((ex) => ({ ex, old: takeOld(ex.exercise_id) }));
      await apiPut(`/api/v1/routines/${w.routine_id}`, {
        exercises: items.map(({ ex, old }, i) => ({
          exercise_id: ex.exercise_id,
          order_index: i,
          superset_id: ex.superset_id,
          rest_seconds: ex.rest_seconds,
          notes: old?.notes ?? null,
          sets: ex.sets.map((s, j) => ({
            set_index: j,
            set_type: s.set_type,
            target_weight_kg: s.weight_kg,
            target_reps: s.reps,
            target_reps_min: old?.sets[j]?.target_reps_min ?? null,
            target_reps_max: old?.sets[j]?.target_reps_max ?? null,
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
        <div className="fixed inset-0 h-[100dvh] z-50 bg-canvas flex flex-col safe-pt safe-pb">
          {/* Top header */}
          <header className="bg-canvas border-b border-ink/[0.07] shrink-0">
            <div className="max-w-3xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={closeSheet}
                  aria-label="Minimize workout"
                  className="p-1.5 -ml-1 rounded-lg text-ink hover:bg-ink/[0.06] cursor-pointer shrink-0"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
                <span className="text-lg font-semibold text-ink truncate">
                  Log Workout
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Start rest timer"
                  onClick={() => {
                    const lastEx = workout.exercises[workout.exercises.length - 1];
                    const secs = lastEx?.rest_seconds ?? defaultRest;
                    if (secs > 0) {
                      startRestTimer(secs, lastEx?.exercise_name ?? "Rest Timer");
                    } else {
                      setSettingsOpen(true);
                    }
                  }}
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-ink hover:bg-ink/[0.08] cursor-pointer transition-colors"
                >
                  <AlarmClock className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={finishing}
                  onClick={handleOpenSaveModal}
                  className="h-9 px-4 rounded-xl bg-primary hover:bg-primary-hover text-on-primary text-sm font-semibold cursor-pointer active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  {finishing ? "Saving..." : "Finish"}
                </button>
              </div>
            </div>

            {/* Watch status strip: only when a watch is paired, or in the Android app */}
            {(wearConnected || isNativeAndroid()) && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="w-full border-t border-ink/[0.05] bg-surface hover:bg-raised transition-colors cursor-pointer"
              >
                <div className="max-w-3xl mx-auto px-4 h-8 flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-ink-muted truncate">
                    <span
                      className={cn(
                        "w-1.5 h-1.5 rounded-full shrink-0",
                        wearConnected ? "bg-success" : "bg-ink-faint"
                      )}
                    />
                    <Watch className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {wearConnected
                        ? wearDeviceName ?? "Wear OS Connected"
                        : "Watch disconnected"}
                    </span>
                  </span>
                  {liveBpm ? (
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-heart tabular-nums shrink-0">
                      <Heart className="w-3 h-3 fill-heart text-heart animate-pulse" />
                      {liveBpm} BPM
                    </span>
                  ) : (
                    <span className="text-xs text-ink-faint shrink-0">
                      {syncing ? "Syncing…" : "Settings"}
                    </span>
                  )}
                </div>
              </button>
            )}

            {/* Left-aligned Duration / Volume / Sets + Tappable Mini Muscle Silhouette */}
            <div className="border-t border-ink/[0.06] bg-canvas">
              <div className="max-w-3xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="grid grid-cols-3 gap-5 sm:gap-8 min-w-0">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs text-ink-muted font-medium">
                      <span className="w-2 h-2 rounded-full bg-accent" />
                      Duration
                    </div>
                    <div className="font-stat text-xl font-semibold text-ink leading-tight">
                      {formatDuration(elapsed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-muted font-medium">Volume</div>
                    <div className="font-stat text-xl font-semibold text-ink leading-tight">
                      {Math.round(formatWeight(totalVolumeKg, unit)).toLocaleString()} {unit}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-ink-muted font-medium">Sets</div>
                    <div className="font-stat text-xl font-semibold text-ink leading-tight">
                      {completedSets}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Open muscle distribution"
                  onClick={() => setMuscleSheetOpen(true)}
                  className="shrink-0 rounded-xl px-1.5 py-1 hover:bg-surface active:bg-raised transition-colors cursor-pointer"
                >
                  <MiniMuscleSilhouette activeMuscles={activeMuscles} />
                </button>
              </div>
            </div>
          </header>

          {/* Main Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-4 py-4 bg-canvas">
            <div className="max-w-3xl mx-auto pb-8 flex flex-col min-h-full">
              {workout.exercises.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center py-8">
                  <Dumbbell className="w-11 h-11 text-ink-muted/75 stroke-[1.5] mb-4" />
                  <h2 className="text-xl font-bold text-ink tracking-tight">
                    Get started
                  </h2>
                  <p className="mt-1.5 text-sm text-ink-muted text-center max-w-[260px]">
                    Add an exercise to start your workout
                  </p>

                  <button
                    type="button"
                    onClick={() => setPickerMode({ open: true, swapIndex: null })}
                    className="mt-6 w-full h-12 rounded-xl bg-primary hover:bg-primary-hover text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <Plus className="w-5 h-5 stroke-[2.25]" /> Add Exercise
                  </button>

                  <div className="mt-3 w-full grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="h-11 rounded-xl bg-raised hover:bg-raised-hover text-ink text-sm font-medium cursor-pointer transition-colors"
                    >
                      Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDiscard(true)}
                      className="h-11 rounded-xl bg-raised hover:bg-danger-well text-danger text-sm font-medium cursor-pointer transition-colors"
                    >
                      Discard Workout
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Editable Workout Title & Description */}
                  <div className="mb-4 space-y-1.5">
                    <input
                      value={workout.title}
                      onChange={(e) => updateMeta({ title: e.target.value })}
                      placeholder="Workout title"
                      className="w-full bg-transparent text-lg font-bold text-ink placeholder-ink-faint focus:outline-none focus:ring-1 focus:ring-ink/40 rounded-lg px-1 py-0.5"
                    />
                    <AutoGrowTextarea
                      value={workout.description ?? ""}
                      onChange={(v) => updateMeta({ description: v })}
                      placeholder="Workout notes (energy, sleep, pump)..."
                      className="bg-transparent text-xs leading-snug text-ink-muted placeholder-ink-faint focus:outline-none focus:ring-1 focus:ring-ink/40 rounded-lg px-1 py-0.5"
                    />
                  </div>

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
                          const inSs = ex.superset_id !== null && ex.superset_id !== undefined;
                          const tightTop =
                            ex.superset_id !== null &&
                            ex.superset_id !== undefined &&
                            prev?.superset_id === ex.superset_id;
                          const tightBottom =
                            ex.superset_id !== null &&
                            ex.superset_id !== undefined &&
                            next?.superset_id === ex.superset_id;
                          return (
                            <div
                              key={ex.clientId ?? ex.exercise_id + i}
                              data-ex-index={i}
                              className={cn(
                                "scroll-mt-44",
                                inSs && "relative pl-3.5",
                                tightTop ? "mt-1.5" : i > 0 ? "mt-4" : ""
                              )}
                            >
                              {inSs && (
                                <>
                                  {/* bracket: one continuous rail per superset group, with arms at both ends */}
                                  <div
                                    aria-hidden
                                    className={cn(
                                      "absolute left-0 w-[5px]",
                                      !tightTop && "rounded-t-full",
                                      !tightBottom && "rounded-b-full"
                                    )}
                                    style={{
                                      backgroundColor: SUPERSET_COLORS[Math.abs(ex.superset_id!) % SUPERSET_COLORS.length],
                                      top: tightTop ? -6 : 0,
                                      bottom: tightBottom ? -6 : 0,
                                    }}
                                  />
                                  {!tightTop && (
                                    <div
                                      aria-hidden
                                      className="absolute left-0 top-0 h-[5px] w-3 rounded-r-full"
                                      style={{ backgroundColor: SUPERSET_COLORS[Math.abs(ex.superset_id!) % SUPERSET_COLORS.length] }}
                                    />
                                  )}
                                  {!tightBottom && (
                                    <div
                                      aria-hidden
                                      className="absolute bottom-0 left-0 h-[5px] w-3 rounded-r-full"
                                      style={{ backgroundColor: SUPERSET_COLORS[Math.abs(ex.superset_id!) % SUPERSET_COLORS.length] }}
                                    />
                                  )}
                                </>
                              )}
                              <SortableActiveExercise
                                ex={ex}
                                exIndex={i}
                                unit={unit}
                                rpeMode={rpeMode}
                                showRpe={prefs.showRpe}
                                showPlateCalc={prefs.showPlateCalc}
                                liveSetIndex={live?.exerciseIndex === i ? live.setIndex : null}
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

                  <button
                    type="button"
                    onClick={() => setPickerMode({ open: true, swapIndex: null })}
                    className="w-full h-12 rounded-xl bg-primary hover:bg-primary-hover text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <Plus className="w-5 h-5 stroke-[2.25]" /> Add Exercise
                  </button>

                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(true)}
                      className="h-11 rounded-xl bg-raised hover:bg-raised-hover text-ink text-sm font-medium cursor-pointer transition-colors"
                    >
                      Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDiscard(true)}
                      className="h-11 rounded-xl bg-raised hover:bg-danger-well text-danger text-sm font-medium cursor-pointer transition-colors"
                    >
                      Discard Workout
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>

          <RestTimerBar />
          <PrCelebrationHost />
        </div>
      )}

      {/* Muscle Distribution Bottom Sheet  */}
      <Dialog.Root open={muscleSheetOpen} onOpenChange={setMuscleSheetOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[55] bg-black/75 backdrop-blur-sm" />
          <Dialog.Content className="fixed inset-x-0 bottom-0 sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 z-[56] w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-surface px-5 pt-3 pb-6 shadow-2xl safe-pb focus:outline-none">
            <div className="w-10 h-1 rounded-full bg-raised-hover mx-auto mb-4 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <Dialog.Title className="text-lg font-bold text-ink">
                Muscle Distribution
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="Close muscle distribution"
                  className="w-8 h-8 rounded-full bg-raised text-ink-muted hover:text-ink flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="py-2">
              <MuscleMap activeMuscles={activeMuscles} frameless hideLegend />
            </div>

            {workout && workout.exercises.length === 0 ? (
              <div className="mt-4 text-center space-y-4">
                <p className="text-sm text-ink-muted">
                  Start adding exercises to see which muscles you&apos;re working
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMuscleSheetOpen(false);
                    setPickerMode({ open: true, swapIndex: null });
                  }}
                  className="w-full h-12 rounded-xl bg-primary hover:bg-primary-hover text-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Plus className="w-5 h-5 stroke-[2.25]" /> Add Exercises
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap justify-center gap-2">
                  {(Object.entries(activeMuscles) as Array<[MuscleGroup, number]>)
                    .filter(([, count]) => count > 0)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 8)
                    .map(([muscle, score]) => (
                      <span
                        key={muscle}
                        className="inline-flex items-center gap-1.5 rounded-full bg-raised border border-ink/[0.06] px-3 py-1 text-xs font-medium text-ink capitalize"
                      >
                        <span className="w-2 h-2 rounded-full bg-accent" />
                        {muscle.replace(/_/g, " ")}
                        <span className="text-ink-muted tabular-nums">{score}</span>
                      </span>
                    ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMuscleSheetOpen(false);
                    setPickerMode({ open: true, swapIndex: null });
                  }}
                  className="w-full h-11 rounded-xl bg-raised hover:bg-raised-hover text-ink text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" /> Add More Exercises
                </button>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Workout Settings Modal  */}
      <Modal
        open={settingsOpen}
        onOpenChange={(o) => {
          setSettingsOpen(o);
          if (!o) setRestPickerExpanded(false);
        }}
        title="Workout Settings"
        maxWidth="max-w-lg"
        fullScreenMobile
        hideHeader
        contentClassName="bg-canvas"
        bodyClassName="p-0 flex flex-col bg-canvas"
      >
        <div className="flex items-center justify-between px-4 h-14 bg-canvas border-b border-ink/[0.07] shrink-0">
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label="Back"
            className="p-1.5 -ml-1.5 rounded-lg text-ink hover:bg-ink/[0.06] cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-base font-semibold text-ink">Workout Settings</h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="text-sm font-semibold text-ink hover:text-ink cursor-pointer"
          >
            Done
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-ink/[0.08] bg-canvas">
          {/* Wear OS Watch */}
          <div className="px-4 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-raised flex items-center justify-center shrink-0">
                <Watch className={cn("w-4.5 h-4.5", wearConnected ? "text-success" : "text-ink-muted")} />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink">Wear OS Watch</div>
                <div className="text-xs text-ink-muted truncate">
                  {wearConnected
                    ? `Connected · ${wearDeviceName ?? "Watch"}${liveBpm ? ` (${liveBpm} BPM)` : ""}`
                    : "Disconnected — open Anvil on your watch"}
                </div>
              </div>
            </div>
            <span
              className={cn(
                "w-2.5 h-2.5 rounded-full shrink-0",
                wearConnected ? "bg-success" : "bg-ink-faint"
              )}
            />
          </div>

          {/* Sounds */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-raised flex items-center justify-center shrink-0 text-ink-muted">
                <Volume2 className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink">Sounds</div>
                <div className="text-xs text-ink-muted">
                  Play audio alert when rest timer finishes
                </div>
              </div>
            </div>
            <Toggle
              checked={soundEnabled}
              onChange={(next) => void handleToggleSound(next)}
              ariaLabel="Toggle workout sounds"
            />
          </div>

          {/* Default Rest Timer */}
          <div>
            <button
              type="button"
              onClick={() => setRestPickerExpanded((v) => !v)}
              className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-surface transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-raised flex items-center justify-center shrink-0 text-ink-muted">
                  <Timer className="w-4.5 h-4.5" />
                </div>
                <div className="text-sm font-medium text-ink">Default Rest Timer</div>
              </div>
              <div className="flex items-center gap-1.5 text-sm text-ink-muted shrink-0">
                <span className="tabular-nums">{formatRestLabel(defaultRest)}</span>
                <ChevronRight
                  className={cn(
                    "w-4 h-4 transition-transform",
                    restPickerExpanded && "rotate-90"
                  )}
                />
              </div>
            </button>
            {restPickerExpanded && (
              <div className="px-4 pb-4 grid grid-cols-3 gap-2">
                {REST_PRESETS.map((secs) => (
                  <button
                    key={secs}
                    type="button"
                    onClick={() => {
                      void handleSetDefaultRest(secs);
                      setRestPickerExpanded(false);
                    }}
                    className={cn(
                      "h-10 rounded-xl text-sm font-medium font-mono cursor-pointer transition-colors",
                      defaultRest === secs
                        ? "bg-primary text-on-primary"
                        : "bg-raised text-ink-soft hover:bg-raised-hover"
                    )}
                  >
                    {formatRestLabel(secs)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Keep Screen Awake */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-raised flex items-center justify-center shrink-0 text-ink-muted">
                <Settings className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink">Keep Screen Awake</div>
                <div className="text-xs text-ink-muted">
                  Prevents your phone screen from dimming during an active workout
                </div>
              </div>
            </div>
            <Toggle
              checked={prefs.keepAwake}
              onChange={(next) => updatePref("keepAwake", next)}
              ariaLabel="Keep screen awake"
            />
          </div>

          {/* Plate Calculator */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-raised flex items-center justify-center shrink-0 text-ink-muted">
                <Calculator className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink">Plate Calculator</div>
                <div className="text-xs text-ink-muted">
                  Show barbell plate calculator option inside exercise menus
                </div>
              </div>
            </div>
            <Toggle
              checked={prefs.showPlateCalc}
              onChange={(next) => updatePref("showPlateCalc", next)}
              ariaLabel="Show plate calculator"
            />
          </div>

          {/* RPE / RIR Tracking */}
          <div className="px-4 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-raised flex items-center justify-center shrink-0 text-ink-muted">
                <BarChart2 className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-ink">RPE / RIR Tracking</div>
                <div className="text-xs text-ink-muted">
                  Display the {rpeMode.toUpperCase()} effort column on each set row
                </div>
              </div>
            </div>
            <Toggle
              checked={prefs.showRpe}
              onChange={(next) => updatePref("showRpe", next)}
              ariaLabel="Toggle RPE tracking column"
            />
          </div>
        </div>
      </Modal>

      <ExercisePickerModal
        open={pickerMode.open}
        onOpenChange={(open) => setPickerMode((p) => ({ ...p, open }))}
        title={pickerMode.swapIndex !== null ? "Replace Exercise" : "Add Exercise"}
        multiSelect={pickerMode.swapIndex === null}
        onSelect={handlePickExercise}
        onSelectMultiple={handlePickMultipleExercises}
        onInspectExercise={(ex) => onOpenExerciseDetail(ex.id)}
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

      {/* Save Workout Modal */}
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

            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  setSavePhoto(await resizePhotoDataUrl(f));
                } catch {
                  toast("Could not read that image", "error");
                }
              }}
            />
            {savePhoto ? (
              <div className="relative">
                <img src={savePhoto} alt="" className="w-full max-h-56 rounded-xl object-cover" />
                <button
                  type="button"
                  onClick={() => setSavePhoto(null)}
                  className="absolute right-2 top-2 rounded-full bg-black/70 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-ink/15 py-5 text-sm text-ink-soft hover:border-ink/40 cursor-pointer"
              >
                <ImagePlus className="w-4.5 h-4.5" /> Add a photo
              </button>
            )}

            <div>
              <Label>Gym</Label>
              {saveGymAdding ? (
                <div className="flex gap-2">
                  <Input
                    autoFocus
                    value={saveGymDraft}
                    onChange={(e) => setSaveGymDraft(e.target.value)}
                    placeholder="Gym name"
                  />
                  <Button
                    size="sm"
                    disabled={!saveGymDraft.trim()}
                    onClick={() => {
                      setSaveGym(saveGymDraft.trim());
                      setSaveGymAdding(false);
                      setSaveGymDraft("");
                    }}
                  >
                    Add
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 shrink-0 text-ink-faint" />
                  <SelectNative
                    aria-label="Gym"
                    value={saveGym}
                    onChange={(e) => {
                      if (e.target.value === "__new") setSaveGymAdding(true);
                      else setSaveGym(e.target.value);
                    }}
                  >
                    <option value="">No gym</option>
                    {Array.from(new Set([...(user?.gyms ?? []), ...(saveGym ? [saveGym] : [])])).map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                    <option value="__new">Add new gym…</option>
                  </SelectNative>
                </div>
              )}
              {saveGym && saveGym !== (user?.default_gym ?? "") && (
                <p className="mt-1 text-xs text-ink-faint">Will be your default for future workouts.</p>
              )}
            </div>

            {/* Live Stats Preview */}
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-well border border-ink/[0.06] p-2.5">
                <div className="text-xs text-ink-muted">Time</div>
                <div className="font-mono text-sm font-bold text-ink tabular-nums">
                  {formatDuration(elapsed)}
                </div>
              </div>
              <div className="rounded-xl bg-well border border-ink/[0.06] p-2.5">
                <div className="text-xs text-ink-muted">Volume</div>
                <div className="font-mono text-sm font-bold text-ink tabular-nums">
                  {Math.round(formatWeight(totalVolumeKg, unit)).toLocaleString()} {unit}
                </div>
              </div>
              <div className="rounded-xl bg-well border border-ink/[0.06] p-2.5">
                <div className="text-xs text-ink-muted">Sets</div>
                <div className="font-mono text-sm font-bold text-success tabular-nums">
                  {completedSets}
                </div>
              </div>
            </div>

            {heartRateSamples.length > 0 && (
              <div className="flex items-center justify-between rounded-xl bg-heart/10 border border-heart/25 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 text-heart font-semibold">
                  <Heart className="w-3.5 h-3.5 fill-heart text-heart" />
                  {Math.round(
                    heartRateSamples.reduce((acc, s) => acc + s.bpm, 0) / heartRateSamples.length
                  )}{" "}
                  BPM avg recorded
                </span>
                <span className="text-xs text-ink-muted">
                  {heartRateSamples.length} samples
                  {activeCaloriesKcal > 0 ? ` · ${Math.round(activeCaloriesKcal)} kcal` : ""}
                  {wearDeviceName ? ` · ${wearDeviceName}` : ""}
                </span>
              </div>
            )}

            {/* Keep Workout Private Switch */}
            <div className="flex items-center justify-between gap-3 rounded-xl bg-well border border-ink/[0.07] p-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={cn(
                    "w-8 h-8 rounded-lg flex items-center justify-center shrink-0",
                    savePrivate ? "bg-warning/15 text-warning" : "bg-ink/10 text-ink"
                  )}
                >
                  {savePrivate ? <Lock className="w-4 h-4" /> : <Globe className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-ink">Keep Workout Private</div>
                  <div className="text-xs text-ink-muted">
                    {savePrivate
                      ? "Only visible to you in your history & private feed."
                      : "Posts automatically to the social feed for likes & comments."}
                  </div>
                </div>
              </div>
              <Toggle
                checked={savePrivate}
                onChange={setSavePrivate}
                ariaLabel="Keep workout private"
              />
            </div>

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
        title="Workout Complete!"
        description={finishSummary?.workout.title}
        maxWidth="max-w-md"
      >
        {finishSummary && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-well border border-ink/[0.06] p-3">
                <div className="text-xs text-ink-muted">Duration</div>
                <div className="font-mono text-base font-bold text-ink tabular-nums mt-0.5">
                  {formatDuration(finishSummary.workout.duration_seconds)}
                </div>
              </div>
              <div className="rounded-xl bg-well border border-ink/[0.06] p-3">
                <div className="text-xs text-ink-muted">Volume</div>
                <div className="font-mono text-base font-bold text-ink tabular-nums mt-0.5">
                  {Math.round(formatWeight(finishSummary.workout.total_volume_kg, unit)).toLocaleString()} {unit}
                </div>
              </div>
              <div className="rounded-xl bg-well border border-ink/[0.06] p-3">
                <div className="text-xs text-ink-muted">Sets</div>
                <div className="font-mono text-base font-bold text-success tabular-nums mt-0.5">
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
              <div className="rounded-xl bg-success/10 border border-success/25 p-3.5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-success ">
                  <Award className="w-4 h-4" />
                  {finishSummary.new_prs.length} New Personal Record{finishSummary.new_prs.length > 1 ? "s" : ""}!
                </div>
                <div className="space-y-1.5">
                  {finishSummary.new_prs.map((pr) => (
                    <div key={pr.id} className="flex items-center justify-between text-xs">
                      <span className="text-ink truncate pr-2">
                        {pr.exercise_name}{" "}
                        <span className="text-ink-muted">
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
              <div className="rounded-xl bg-ink/10 border border-ink/40 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <RefreshCw className="w-4 h-4 text-ink" />
                  Update routine with new values?
                </div>
                <ul className="text-xs text-ink-muted space-y-1 list-disc list-inside">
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
              <div className="flex items-center justify-between gap-2 rounded-xl bg-well border border-ink/[0.08] px-3.5 py-2.5">
                <div className="flex items-center gap-2 min-w-0 text-xs font-semibold text-ink">
                  {finishSummary.post_visibility === "private" ? (
                    <>
                      <Lock className="w-3.5 h-3.5 text-warning shrink-0" />
                      <span>Saved Privately</span>
                    </>
                  ) : (
                    <>
                      <Globe className="w-3.5 h-3.5 text-success shrink-0" />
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
