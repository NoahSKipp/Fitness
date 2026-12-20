import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  rectSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Archive,
  Award,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Copy,
  Dumbbell,
  Edit2,
  FolderPlus,
  GripVertical,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import {
  EQUIPMENT_LABELS,
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  SUPERSET_COLORS,
  formatDuration,
  formatWeight,
} from "@anvil/shared";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../lib/api";
import type { Exercise, Routine, RoutineFolder, Workout } from "../lib/types";
import { useActiveWorkoutStore } from "../stores/active-workout-store";
import { useAuthStore } from "../stores/auth-store";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Modal,
  SelectNative,
  cn,
  useToast,
} from "../components/ui/primitives";
import { RoutineBuilderModal } from "../components/workout/RoutineBuilderModal";
import { ExerciseThumbnail } from "../components/workout/ExerciseMedia";

export function WorkoutPage({
  onOpenExerciseDetail,
  openBuilderSignal,
  onBuilderSignalConsumed,
}: {
  onOpenExerciseDetail: (exerciseId: string) => void;
  openBuilderSignal?: number;
  onBuilderSignalConsumed?: () => void;
}) {
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const { startWorkout, startFromHistory, workout: activeWorkout, openSheet } =
    useActiveWorkoutStore();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [section, setSection] = useState<"routines" | "exercises" | "history">("routines");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedWorkouts, setExpandedWorkouts] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState<Routine | null>(null);
  const [defaultFolderId, setDefaultFolderId] = useState<string | null>(null);

  useEffect(() => {
    if (openBuilderSignal) {
      setSection("routines");
      setEditingRoutine(null);
      setDefaultFolderId(null);
      setBuilderOpen(true);
      onBuilderSignalConsumed?.();
    }
  }, [openBuilderSignal, onBuilderSignalConsumed]);

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [editingFolder, setEditingFolder] = useState<RoutineFolder | null>(null);

  const [exSearch, setExSearch] = useState("");
  const [exMuscle, setExMuscle] = useState("");

  const { data: foldersData } = useQuery({
    queryKey: ["routine-folders"],
    queryFn: () => apiGet<{ folders: RoutineFolder[] }>("/api/v1/routine-folders"),
  });

  const { data: routinesData } = useQuery({
    queryKey: ["routines", showArchived],
    queryFn: () =>
      apiGet<{ routines: Routine[] }>(`/api/v1/routines?include_archived=${showArchived}`),
  });

  const { data: exercisesData } = useQuery({
    queryKey: ["exercises", exSearch, exMuscle],
    queryFn: () => {
      const params = new URLSearchParams();
      if (exSearch.trim()) params.set("q", exSearch.trim());
      if (exMuscle) params.set("muscle_group", exMuscle);
      return apiGet<{ exercises: Exercise[] }>(`/api/v1/exercises?${params.toString()}`);
    },
    enabled: section === "exercises",
  });

  const { data: historyData } = useQuery({
    queryKey: ["workouts", "history"],
    queryFn: () => apiGet<{ workouts: Workout[] }>("/api/v1/workouts?limit=30"),
    enabled: section === "history",
  });

  const saveFolderMutation = useMutation({
    mutationFn: () =>
      editingFolder
        ? apiPut(`/api/v1/routine-folders/${editingFolder.id}`, { name: folderName.trim() })
        : apiPost("/api/v1/routine-folders", { name: folderName.trim() }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
      toast(editingFolder ? "Folder renamed" : "Folder created", "success");
      setFolderModalOpen(false);
      setFolderName("");
      setEditingFolder(null);
    },
    onError: (err: Error) => toast(err.message, "error"),
  });

  const folders = foldersData?.folders ?? [];
  const routines = routinesData?.routines ?? [];

  const handleStartRoutine = async (routine?: Routine) => {
    try {
      await startWorkout(routine ? { routineId: routine.id } : { title: "Quick Workout" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to start workout", "error");
    }
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const reorderGroup = async (group: Routine[], event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = group.findIndex((r) => r.id === active.id);
    const newIndex = group.findIndex((r) => r.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const reordered = arrayMove(group, oldIndex, newIndex);
    try {
      await apiPut("/api/v1/routines/reorder", {
        items: reordered.map((r, idx) => ({
          id: r.id,
          sort_order: idx,
          folder_id: r.folder_id,
        })),
      });
      await queryClient.invalidateQueries({ queryKey: ["routines"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to reorder routines", "error");
    }
  };

  const renderRoutineCard = (r: Routine) => (
    <SortableRoutineCard
      key={r.id}
      routine={r}
      onStart={() => handleStartRoutine(r)}
      onEdit={() => {
        setEditingRoutine(r);
        setBuilderOpen(true);
      }}
      onDuplicate={async () => {
        await apiPost(`/api/v1/routines/${r.id}/duplicate`);
        queryClient.invalidateQueries({ queryKey: ["routines"] });
        toast("Routine duplicated", "success");
      }}
      onToggleArchive={async () => {
        await apiPatch(`/api/v1/routines/${r.id}/archive`, { is_archived: !r.is_archived });
        queryClient.invalidateQueries({ queryKey: ["routines"] });
        toast(r.is_archived ? "Routine restored" : "Routine archived", "info");
      }}
      onDelete={async () => {
        await apiDelete(`/api/v1/routines/${r.id}`);
        queryClient.invalidateQueries({ queryKey: ["routines"] });
        toast("Routine deleted", "info");
      }}
    />
  );

  const renderRoutineGrid = (group: Routine[]) => (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={(e) => void reorderGroup(group, e)}
    >
      <SortableContext items={group.map((r) => r.id)} strategy={rectSortingStrategy}>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {group.map(renderRoutineCard)}
        </div>
      </SortableContext>
    </DndContext>
  );

  const unassignedRoutines = routines.filter((r) => !r.folder_id);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Workout</h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Routines, supersets, zero-friction logging & exercise history.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeWorkout ? (
            <Button onClick={openSheet}>
              <Play className="w-4 h-4 fill-white" /> Resume Active Workout
            </Button>
          ) : (
            <Button onClick={() => handleStartRoutine()}>
              <Plus className="w-4 h-4" /> Start Empty Workout
            </Button>
          )}
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-1 rounded-xl bg-[#121721] border border-white/[0.06] p-1 w-fit">
        {(["routines", "exercises", "history"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setSection(t)}
            className={cn(
              "px-4 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer",
              section === t
                ? "bg-[#2563EB] text-white"
                : "text-[#9CA3AF] hover:text-white"
            )}
          >
            {t}
          </button>
        ))}
      </div>

      {section === "routines" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditingRoutine(null);
                  setDefaultFolderId(null);
                  setBuilderOpen(true);
                }}
              >
                <Plus className="w-3.5 h-3.5" /> New Routine
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setEditingFolder(null);
                  setFolderName("");
                  setFolderModalOpen(true);
                }}
              >
                <FolderPlus className="w-3.5 h-3.5" /> New Folder
              </Button>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#9CA3AF] cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="accent-[#3B82F6]"
              />
              Show archived
            </label>
          </div>

          {folders.length === 0 && routines.length === 0 ? (
            <EmptyState
              icon={<Dumbbell className="w-6 h-6" />}
              title="No routines yet"
              description="Create folders like PPL Split or Upper/Lower and build structured routines with supersets and rest timers."
              action={
                <Button onClick={() => setBuilderOpen(true)}>
                  <Plus className="w-4 h-4" /> Create First Routine
                </Button>
              }
            />
          ) : (
            <div className="space-y-4">
              {folders.map((folder) => {
                const folderRoutines = routines.filter((r) => r.folder_id === folder.id);
                const isCollapsed = collapsed[folder.id];
                return (
                  <div key={folder.id} className="space-y-2.5">
                    <div className="flex items-center justify-between px-1">
                      <button
                        onClick={() =>
                          setCollapsed((p) => ({ ...p, [folder.id]: !p[folder.id] }))
                        }
                        className="flex items-center gap-2 text-sm font-semibold text-white cursor-pointer"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-[#6B7280]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#6B7280]" />
                        )}
                        {folder.name}
                        <Badge tone="neutral">{folderRoutines.length}</Badge>
                      </button>
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Add routine to folder"
                          onClick={() => {
                            setEditingRoutine(null);
                            setDefaultFolderId(folder.id);
                            setBuilderOpen(true);
                          }}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Rename folder"
                          onClick={() => {
                            setEditingFolder(folder);
                            setFolderName(folder.name);
                            setFolderModalOpen(true);
                          }}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Delete folder"
                          onClick={async () => {
                            await apiDelete(`/api/v1/routine-folders/${folder.id}`);
                            queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
                            queryClient.invalidateQueries({ queryKey: ["routines"] });
                            toast("Folder removed (routines preserved)", "info");
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#FB7185]" />
                        </Button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      folderRoutines.length === 0 ? (
                        <div className="text-xs text-[#6B7280] pl-6">Empty folder.</div>
                      ) : (
                        renderRoutineGrid(folderRoutines)
                      )
                    )}
                  </div>
                );
              })}

              {unassignedRoutines.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-sm font-semibold text-white px-1 flex items-center gap-2">
                    My Routines <Badge tone="neutral">{unassignedRoutines.length}</Badge>
                  </div>
                  {renderRoutineGrid(unassignedRoutines)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {section === "exercises" && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-[1fr_220px] gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search exercise library..."
                value={exSearch}
                onChange={(e) => setExSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <SelectNative value={exMuscle} onChange={(e) => setExMuscle(e.target.value)}>
              <option value="">All Muscle Groups</option>
              {MUSCLE_GROUPS.map((m) => (
                <option key={m} value={m}>
                  {MUSCLE_GROUP_LABELS[m]}
                </option>
              ))}
            </SelectNative>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(exercisesData?.exercises ?? []).map((ex) => (
              <button
                key={ex.id}
                onClick={() => onOpenExerciseDetail(ex.id)}
                className="flex items-center gap-3 text-left rounded-xl bg-[#121721] border border-white/[0.08] p-3 hover:border-[#1780EA]/50 hover:bg-[#171E2C] transition-colors cursor-pointer"
              >
                <ExerciseThumbnail name={ex.name} imageUrls={ex.image_urls} className="w-11 h-11" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-white truncate">{ex.name}</div>
                    {ex.is_custom && <Badge tone="cyan">Custom</Badge>}
                  </div>
                  <div className="text-[11px] text-[#9CA3AF] mt-0.5 truncate">
                    {MUSCLE_GROUP_LABELS[ex.primary_muscle]} · {EQUIPMENT_LABELS[ex.equipment]}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {section === "history" && (
        <div className="space-y-3">
          {(historyData?.workouts ?? []).length === 0 ? (
            <EmptyState
              icon={<Dumbbell className="w-6 h-6" />}
              title="No completed workouts yet"
              description="Start a workout above and complete your first session to see PRs and history here."
            />
          ) : (
            (historyData?.workouts ?? []).map((w, wIdx) => {
              const isExpanded = expandedWorkouts[w.id] ?? wIdx === 0;
              return (
                <Card key={w.id} className="overflow-hidden">
                  <div className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedWorkouts((prev) => ({ ...prev, [w.id]: !isExpanded }))
                        }
                        className="text-left min-w-0 flex-1 cursor-pointer group"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-sm font-semibold text-white group-hover:text-[#60A5FA] truncate">
                            {w.title}
                          </h3>
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          {new Date(w.end_time ?? w.start_time).toLocaleString()}
                        </div>
                        {w.description && (
                          <p className="text-xs text-[#9CA3AF] mt-1 whitespace-pre-line">{w.description}</p>
                        )}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        {w.personal_records.length > 0 && (
                          <Badge tone="emerald">
                            <Award className="w-3 h-3" /> {w.personal_records.length} PR
                          </Badge>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Repeat Workout"
                          onClick={async () => {
                            try {
                              await startFromHistory(w);
                              toast(`Started "${w.title}" with previous values`, "success");
                            } catch (err) {
                              toast(
                                err instanceof Error ? err.message : "Failed to repeat workout",
                                "error"
                              );
                            }
                          }}
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-[#34D399]" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Save as Routine"
                          onClick={async () => {
                            try {
                              await apiPost(`/api/v1/workouts/${w.id}/to-routine`, { name: w.title });
                              queryClient.invalidateQueries({ queryKey: ["routines"] });
                              toast(`Saved "${w.title}" as a routine!`, "success");
                            } catch (err) {
                              toast(
                                err instanceof Error ? err.message : "Failed to convert workout",
                                "error"
                              );
                            }
                          }}
                        >
                          <BookmarkPlus className="w-3.5 h-3.5 text-[#60A5FA]" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Delete workout"
                          onClick={async () => {
                            await apiDelete(`/api/v1/workouts/${w.id}`);
                            queryClient.invalidateQueries({ queryKey: ["workouts"] });
                            queryClient.invalidateQueries({ queryKey: ["analytics"] });
                            toast("Workout deleted & PRs updated", "info");
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-[#FB7185]" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-[#9CA3AF] tabular-nums">
                      <div className="flex items-center gap-4">
                        <span>{formatDuration(w.duration_seconds)}</span>
                        <span>
                          {Math.round(formatWeight(w.total_volume_kg, unit)).toLocaleString()} {unit}
                        </span>
                        <span>{w.total_sets} sets</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedWorkouts((prev) => ({ ...prev, [w.id]: !isExpanded }))
                        }
                        className="font-sans text-[11px] font-medium text-[#60A5FA] hover:text-[#93C5FD] cursor-pointer"
                      >
                        {isExpanded ? "Hide sets" : "View sets"}
                      </button>
                    </div>

                    {!isExpanded && (
                      <div className="text-xs text-[#D1D5DB] flex flex-wrap gap-1.5">
                        {w.exercises.map((e) => {
                          const completed = e.sets.filter((s) => s.is_completed);
                          const totalDistKm = completed.reduce((s, st) => s + (st.distance_km ?? 0), 0);
                          return (
                            <span
                              key={e.id ?? `${e.exercise_id}-${e.order_index}`}
                              className="inline-flex items-center gap-1 rounded-md bg-[#0B0E14] border border-white/[0.06] px-2 py-0.5 text-[11px]"
                            >
                              {e.superset_id !== null && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{
                                    backgroundColor:
                                      SUPERSET_COLORS[Math.abs(e.superset_id) % SUPERSET_COLORS.length],
                                  }}
                                />
                              )}
                              {totalDistKm > 0
                                ? `${e.exercise_name} (${totalDistKm.toFixed(2)} km)`
                                : `${completed.length}× ${e.exercise_name}`}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {isExpanded && (
                    <div className="border-t border-white/[0.06] bg-[#0B0E14]/60 divide-y divide-white/[0.05]">
                      {w.exercises.map((e) => {
                        const hasSs = e.superset_id !== null && e.superset_id !== undefined;
                        const ssColor = hasSs
                          ? SUPERSET_COLORS[Math.abs(e.superset_id!) % SUPERSET_COLORS.length]
                          : undefined;
                        let workingNum = 0;
                        return (
                          <div
                            key={e.id ?? `${e.exercise_id}-${e.order_index}`}
                            className="px-4 py-3 space-y-2"
                            style={{
                              borderLeft: ssColor ? `3px solid ${ssColor}` : undefined,
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => onOpenExerciseDetail(e.exercise_id)}
                                className="flex items-center gap-2 text-left min-w-0 cursor-pointer group"
                              >
                                <span className="text-xs font-semibold text-[#60A5FA] group-hover:underline truncate">
                                  {e.exercise_name}
                                </span>
                                {hasSs && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[9px] font-bold text-white shrink-0 leading-none"
                                    style={{ backgroundColor: ssColor }}
                                  >
                                    SS {String.fromCharCode(65 + e.superset_id!)}
                                  </span>
                                )}
                              </button>
                              <span className="text-[10px] text-[#6B7280] font-mono shrink-0">
                                {e.sets.length} set{e.sets.length === 1 ? "" : "s"}
                              </span>
                            </div>
                            {e.notes && (
                              <p className="text-[11px] text-[#9CA3AF] italic">{e.notes}</p>
                            )}
                            <div className="space-y-1">
                              {e.sets.map((s, sIdx) => {
                                if (s.set_type !== "warmup") workingNum++;
                                const badgeLabel =
                                  s.set_type === "warmup"
                                    ? "W"
                                    : s.set_type === "failure"
                                    ? "F"
                                    : s.set_type === "dropset"
                                    ? "D"
                                    : String(workingNum);
                                const badgeCls =
                                  s.set_type === "warmup"
                                    ? "text-[#FBBF24] bg-[#F59E0B]/15"
                                    : s.set_type === "failure"
                                    ? "text-[#FB7185] bg-[#F43F5E]/15"
                                    : s.set_type === "dropset"
                                    ? "text-[#22D3EE] bg-[#06B6D4]/15"
                                    : "text-[#D1D5DB] bg-white/[0.06]";
                                const isCardio = s.distance_km !== null && s.distance_km > 0;
                                const metricText = isCardio
                                  ? `${s.distance_km} km${s.duration_seconds ? ` · ${formatDuration(s.duration_seconds)}` : ""}`
                                  : s.weight_kg !== null && s.weight_kg > 0
                                  ? `${formatWeight(s.weight_kg, unit)} ${unit} × ${s.reps ?? 0}`
                                  : s.reps !== null
                                  ? `BW × ${s.reps}`
                                  : s.duration_seconds
                                  ? formatDuration(s.duration_seconds)
                                  : "—";

                                return (
                                  <div
                                    key={s.id ?? sIdx}
                                    className="grid grid-cols-[28px_1fr_auto] items-center gap-2 text-xs font-mono tabular-nums"
                                  >
                                    <span
                                      className={cn(
                                        "h-5 w-6 rounded flex items-center justify-center text-[10px] font-bold",
                                        badgeCls
                                      )}
                                    >
                                      {badgeLabel}
                                    </span>
                                    <span className="text-[#E5E7EB]">{metricText}</span>
                                    <span className="text-[11px] text-[#6B7280]">
                                      {s.rpe !== null ? `RPE ${s.rpe}` : ""}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* Folder Modal */}
      <Modal
        open={folderModalOpen}
        onOpenChange={setFolderModalOpen}
        title={editingFolder ? "Rename Folder" : "New Routine Folder"}
        maxWidth="max-w-sm"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!folderName.trim()) return;
            saveFolderMutation.mutate();
          }}
        >
          <div>
            <Label>Folder Name</Label>
            <Input
              autoFocus
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="e.g. PPL Split, Upper / Lower, Deload"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setFolderModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveFolderMutation.isPending}>
              Save
            </Button>
          </div>
        </form>
      </Modal>

      <RoutineBuilderModal
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        routine={editingRoutine}
        folders={folders}
        defaultFolderId={defaultFolderId}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ["routines"] })}
      />
    </div>
  );
}

function SortableRoutineCard({
  routine: r,
  onStart,
  onEdit,
  onDuplicate,
  onToggleArchive,
  onDelete,
}: {
  routine: Routine;
  onStart: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: r.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className={cn(isDragging && "opacity-75 z-10")}>
      <Card
        className={cn(
          "p-4 flex flex-col justify-between gap-3 hover:border-white/15 transition-colors h-full",
          r.is_archived && "opacity-60"
        )}
      >
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-1.5 min-w-0">
              <button
                type="button"
                title="Drag to reorder routine"
                className="mt-0.5 p-0.5 text-[#6B7280] hover:text-white cursor-grab active:cursor-grabbing touch-none shrink-0"
                {...attributes}
                {...listeners}
              >
                <GripVertical className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-white truncate">{r.name}</h3>
                <p className="text-[11px] text-[#6B7280] mt-0.5 tabular-nums">
                  {r.exercises.length} exercise{r.exercises.length === 1 ? "" : "s"} ·{" "}
                  {r.exercises.reduce((sum, e) => sum + e.sets.length, 0)} sets
                </p>
              </div>
            </div>
            {r.is_archived && <Badge tone="amber">Archived</Badge>}
          </div>

          <div className="text-xs text-[#9CA3AF] space-y-1 pl-5">
            {r.exercises.slice(0, 4).map((e) => (
              <div key={e.id ?? e.exercise_id} className="flex items-center gap-1.5 truncate">
                {e.superset_id !== null && (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        SUPERSET_COLORS[Math.abs(e.superset_id) % SUPERSET_COLORS.length],
                    }}
                  />
                )}
                <span className="truncate">
                  {e.sets.length}× {e.exercise_name}
                </span>
              </div>
            ))}
            {r.exercises.length > 4 && (
              <div className="text-[11px] text-[#6B7280]">+{r.exercises.length - 4} more</div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 pt-2 border-t border-white/[0.06]">
          <Button size="sm" className="flex-1" onClick={onStart}>
            <Play className="w-3.5 h-3.5 fill-white" /> Start Routine
          </Button>
          <Button size="icon" variant="ghost" title="Edit routine" onClick={onEdit}>
            <Edit2 className="w-3.5 h-3.5" />
          </Button>
          <Button size="icon" variant="ghost" title="Duplicate routine" onClick={onDuplicate}>
            <Copy className="w-3.5 h-3.5" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            title={r.is_archived ? "Unarchive" : "Archive"}
            onClick={onToggleArchive}
          >
            <Archive className="w-3.5 h-3.5" />
          </Button>
          <Button size="icon" variant="ghost" title="Delete routine" onClick={onDelete}>
            <Trash2 className="w-3.5 h-3.5 text-[#FB7185]" />
          </Button>
        </div>
      </Card>
    </div>
  );
}
