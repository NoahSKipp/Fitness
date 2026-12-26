import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, Info, Search, X } from "lucide-react";
import {
  EQUIPMENT_LABELS,
  EQUIPMENT_TYPES,
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  TRACKING_TYPES,
  type EquipmentType,
  type MuscleGroup,
  type TrackingType,
} from "@anvil/shared";
import { apiGet, apiPost } from "../../lib/api";
import type { Exercise } from "../../lib/types";
import { Button, Input, Label, Modal, SelectNative, Textarea, cn, useToast } from "../ui/primitives";
import { ExerciseThumbnail } from "./ExerciseMedia";

const RECENT_KEY = "anvil_recent_exercise_ids";
const MAX_RECENTS = 15;

function readRecentIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function pushRecentIds(ids: string[]) {
  if (ids.length === 0) return;
  try {
    const existing = readRecentIds();
    const merged = [...ids, ...existing.filter((id) => !ids.includes(id))].slice(0, MAX_RECENTS);
    localStorage.setItem(RECENT_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

export function ExercisePickerModal({
  open,
  onOpenChange,
  onSelect,
  onSelectMultiple,
  onInspectExercise,
  multiSelect = false,
  title = "Add Exercise",
  accepts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect?: (exercise: Exercise) => void;
  onSelectMultiple?: (exercises: Exercise[]) => void;
  onInspectExercise?: (exercise: Exercise) => void;
  multiSelect?: boolean;
  title?: string;
  /** Only offers exercises that pass, and no new ones. */
  accepts?: (exercise: Exercise) => boolean;
}) {
  const [search, setSearch] = useState("");
  const [muscle, setMuscle] = useState<string>("");
  const [equipment, setEquipment] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [selectedMap, setSelectedMap] = useState<Map<string, Exercise>>(() => new Map());
  const [recentIds, setRecentIds] = useState<string[]>(() => readRecentIds());

  const [newName, setNewName] = useState("");
  const [newMuscle, setNewMuscle] = useState<MuscleGroup>("chest");
  const [newEquip, setNewEquip] = useState<EquipmentType>("dumbbell");
  const [newTrack, setNewTrack] = useState<TrackingType>("weight_reps");
  const [newNotes, setNewNotes] = useState("");

  const queryClient = useQueryClient();
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      setSearch("");
      setMuscle("");
      setEquipment("");
      setSelectedMap(new Map());
      setRecentIds(readRecentIds());
      setCreating(false);
    }
  }, [open]);

  const { data, isLoading } = useQuery({
    queryKey: ["exercises", search, muscle, equipment],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (muscle) params.set("muscle_group", muscle);
      if (equipment) params.set("equipment", equipment);
      return apiGet<{ exercises: Exercise[] }>(`/api/v1/exercises?${params.toString()}`);
    },
    enabled: open,
  });

  const commitSelection = (list: Exercise[]) => {
    if (list.length === 0) return;
    pushRecentIds(list.map((e) => e.id));
    setRecentIds(readRecentIds());
    if (multiSelect && onSelectMultiple) {
      onSelectMultiple(list);
    } else if (onSelectMultiple && list.length > 1) {
      onSelectMultiple(list);
    } else if (onSelect) {
      list.forEach((ex) => onSelect(ex));
    } else if (onSelectMultiple) {
      onSelectMultiple(list);
    }
    setSelectedMap(new Map());
    onOpenChange(false);
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiPost<{ exercise: Exercise }>("/api/v1/exercises", {
        name: newName.trim(),
        primary_muscle: newMuscle,
        equipment: newEquip,
        tracking_type: newTrack,
        instructions: newNotes.trim() || null,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["exercises"] });
      toast(`Created "${res.exercise.name}"`, "success");
      setCreating(false);
      setNewName("");
      setNewNotes("");
      commitSelection([res.exercise]);
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const all = data?.exercises;
  const exercises = useMemo(() => (accepts ? all?.filter(accepts) : all) ?? [], [all, accepts]);
  const hasFilters = Boolean(search.trim() || muscle || equipment);

  const { recentExercises, otherExercises } = useMemo(() => {
    if (hasFilters || recentIds.length === 0) {
      return { recentExercises: [] as Exercise[], otherExercises: exercises };
    }
    const byId = new Map(exercises.map((e) => [e.id, e]));
    const recents: Exercise[] = [];
    const seen = new Set<string>();
    for (const id of recentIds) {
      const ex = byId.get(id);
      if (ex && !seen.has(id)) {
        recents.push(ex);
        seen.add(id);
      }
    }
    const rest = exercises.filter((e) => !seen.has(e.id));
    return { recentExercises: recents, otherExercises: rest };
  }, [exercises, hasFilters, recentIds]);

  const toggleExercise = (ex: Exercise) => {
    if (!multiSelect) {
      commitSelection([ex]);
      return;
    }
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(ex.id)) {
        next.delete(ex.id);
      } else {
        next.set(ex.id, ex);
      }
      return next;
    });
  };

  const renderRow = (ex: Exercise) => {
    const selected = selectedMap.has(ex.id);
    return (
      <div
        key={ex.id}
        role="button"
        tabIndex={0}
        onClick={() => toggleExercise(ex)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggleExercise(ex);
          }
        }}
        className={cn(
          "relative w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer select-none",
          selected
            ? "bg-ink/10 before:content-[''] before:absolute before:left-0 before:inset-y-1.5 before:w-[3px] before:rounded-r-full before:bg-ink"
            : "hover:bg-surface active:bg-raised"
        )}
      >
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className="relative shrink-0">
            <ExerciseThumbnail
              name={ex.name}
              slug={ex.slug}
              primaryMuscle={ex.primary_muscle}
              imageUrls={ex.image_urls}
              className={cn(
                "w-11 h-11",
                selected && "ring-2 ring-ink/40 ring-offset-1 ring-offset-[#0a0908]"
              )}
            />
            {selected && (
              <span className="absolute -bottom-0.5 -right-0.5 w-4.5 h-4.5 rounded-full bg-ink border-2 border-canvas flex items-center justify-center shadow">
                <Check className="w-2.5 h-2.5 text-canvas stroke-[3]" />
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-ink leading-snug">
              {ex.name}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5 text-xs text-ink-muted truncate">
              <span className="capitalize">{MUSCLE_GROUP_LABELS[ex.primary_muscle]}</span>
              <span className="text-ink-faint">·</span>
              <span className="capitalize">{EQUIPMENT_LABELS[ex.equipment]}</span>
              {ex.is_custom && (
                <>
                  <span className="text-ink-faint">·</span>
                  <span className="text-ink text-xs font-medium">Custom</span>
                </>
              )}
            </div>
          </div>
        </div>

        {onInspectExercise && (
          <button
            type="button"
            aria-label={`View ${ex.name} details`}
            onClick={(e) => {
              e.stopPropagation();
              onInspectExercise(ex);
            }}
            className="w-8 h-8 rounded-full border border-ink/[0.14] text-ink-muted hover:text-ink hover:border-ink/30 hover:bg-ink/[0.06] flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <Info className="w-4 h-4" />
          </button>
        )}
      </div>
    );
  };

  const selectedCount = selectedMap.size;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={creating ? "Create Custom Exercise" : title}
      maxWidth="max-w-2xl"
      fullScreenMobile
      hideHeader
      contentClassName="sm:h-[88vh] bg-canvas"
      bodyClassName="flex flex-col overflow-hidden p-0 bg-canvas"
    >
      {creating ? (
        <div className="h-full flex flex-col min-h-0 bg-canvas">
          <div className="flex items-center justify-between px-4 h-14 bg-canvas border-b border-ink/[0.07] shrink-0">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="inline-flex items-center gap-1 text-sm font-medium text-ink hover:text-ink cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" /> Back
            </button>
            <h2 className="text-base font-semibold text-ink">Create Exercise</h2>
            <span className="w-12" />
          </div>

          <form
            className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              createMutation.mutate();
            }}
          >
            <div>
              <Label>Exercise Name</Label>
              <Input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Incline Cable Chest Press"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Primary Muscle</Label>
                <SelectNative
                  value={newMuscle}
                  onChange={(e) => setNewMuscle(e.target.value as MuscleGroup)}
                >
                  {MUSCLE_GROUPS.map((m) => (
                    <option key={m} value={m}>
                      {MUSCLE_GROUP_LABELS[m]}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div>
                <Label>Equipment</Label>
                <SelectNative
                  value={newEquip}
                  onChange={(e) => setNewEquip(e.target.value as EquipmentType)}
                >
                  {EQUIPMENT_TYPES.map((eq) => (
                    <option key={eq} value={eq}>
                      {EQUIPMENT_LABELS[eq]}
                    </option>
                  ))}
                </SelectNative>
              </div>
            </div>
            <div>
              <Label>Tracking Type</Label>
              <SelectNative
                value={newTrack}
                onChange={(e) => setNewTrack(e.target.value as TrackingType)}
              >
                {TRACKING_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div>
              <Label>Instructions / Notes (optional)</Label>
              <Textarea
                rows={3}
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Form cues..."
              />
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <Button type="button" variant="secondary" onClick={() => setCreating(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Saving..." : "Create & Add"}
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div className="relative h-full flex flex-col min-h-0 bg-canvas">
          {/* Top header */}
          <div className="flex items-center justify-between px-4 h-14 bg-canvas border-b border-ink/[0.07] shrink-0">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="text-sm font-medium text-ink hover:text-ink cursor-pointer min-w-[56px] text-left"
            >
              Cancel
            </button>
            <h2 className="text-base font-semibold text-ink truncate px-2">{title}</h2>
            {accepts ? (
              <span className="min-w-[56px]" />
            ) : (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="text-sm font-medium text-ink hover:text-ink cursor-pointer min-w-[56px] text-right"
              >
                Create
              </button>
            )}
          </div>

          {/* Search & Filter Pills */}
          <div className="px-4 pt-3 pb-3 bg-canvas space-y-2.5 shrink-0 border-b border-ink/[0.06]">
            <div className="relative">
              <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                placeholder="Search exercise"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full h-10 rounded-xl bg-raised pl-10 pr-9 text-sm text-ink placeholder-ink-muted focus:outline-none focus:ring-2 focus:ring-ink/40"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-ink-muted hover:text-ink cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={equipment}
                onChange={(e) => setEquipment(e.target.value)}
                aria-label="Filter by equipment"
                className="h-9.5 w-full rounded-xl bg-raised px-3 text-sm font-medium text-ink text-center border border-ink/[0.06] focus:outline-none focus:ring-2 focus:ring-ink/40"
              >
                <option value="">All Equipment</option>
                {EQUIPMENT_TYPES.map((eq) => (
                  <option key={eq} value={eq}>
                    {EQUIPMENT_LABELS[eq]}
                  </option>
                ))}
              </select>
              <select
                value={muscle}
                onChange={(e) => setMuscle(e.target.value)}
                aria-label="Filter by muscle group"
                className="h-9.5 w-full rounded-xl bg-raised px-3 text-sm font-medium text-ink text-center border border-ink/[0.06] focus:outline-none focus:ring-2 focus:ring-ink/40"
              >
                <option value="">All Muscles</option>
                {MUSCLE_GROUPS.map((m) => (
                  <option key={m} value={m}>
                    {MUSCLE_GROUP_LABELS[m]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Exercise List */}
          <div
            className={cn(
              "flex-1 min-h-0 overflow-y-auto bg-canvas overscroll-contain",
              selectedCount > 0 ? "pb-24" : "pb-6"
            )}
          >
            {isLoading ? (
              <div className="p-10 text-center text-sm text-ink-muted">Loading exercises...</div>
            ) : exercises.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <div className="text-sm text-ink-muted">
                  No exercises matched your filter.
                </div>
                {!accepts && (
                  <Button variant="secondary" onClick={() => setCreating(true)}>
                    Create Custom Exercise
                  </Button>
                )}
              </div>
            ) : (
              <div>
                {recentExercises.length > 0 && (
                  <div>
                    <div className="px-4 pt-3.5 pb-1.5 text-xs font-medium text-ink-muted">
                      Recent Exercises
                    </div>
                    <div className="divide-y divide-ink/[0.06]">
                      {recentExercises.map(renderRow)}
                    </div>
                  </div>
                )}

                {otherExercises.length > 0 && (
                  <div>
                    <div className="px-4 pt-4 pb-1.5 text-xs font-medium text-ink-muted">
                      {hasFilters
                        ? `Results (${otherExercises.length})`
                        : recentExercises.length > 0
                        ? "All Exercises"
                        : "Popular Exercises"}
                    </div>
                    <div className="divide-y divide-ink/[0.06]">
                      {otherExercises.map(renderRow)}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Floating Multi-Select CTA */}
          {multiSelect && selectedCount > 0 && (
            <div className="absolute inset-x-0 bottom-0 p-4 pt-3 bg-gradient-to-t from-canvas via-canvas/95 to-transparent safe-pb">
              <button
                type="button"
                onClick={() => commitSelection(Array.from(selectedMap.values()))}
                className="w-full h-12 rounded-xl bg-primary hover:bg-primary-hover text-on-primary text-sm font-semibold  active:scale-[0.99] transition-all cursor-pointer"
              >
                Add {selectedCount} {selectedCount === 1 ? "Exercise" : "Exercises"}
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
