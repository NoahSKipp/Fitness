import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  ClipboardList,
  Copy,
  Download,
  Dumbbell,
  Edit2,
  FolderPlus,
  GripVertical,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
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
import { HevyRoutineImportModal } from "../components/workout/HevyRoutineImportModal";
import { ExerciseThumbnail } from "../components/workout/ExerciseMedia";

const SECTION_LABELS: Record<"routines" | "exercises" | "history", string> = {
  routines: "Workout",
  exercises: "Exercises",
  history: "History",
};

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
  const [unassignedCollapsed, setUnassignedCollapsed] = useState(false);
  const [expandedWorkouts, setExpandedWorkouts] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["routine-folders"] }),
        queryClient.invalidateQueries({ queryKey: ["routines"] }),
        queryClient.invalidateQueries({ queryKey: ["exercises"] }),
        queryClient.invalidateQueries({ queryKey: ["workouts"] }),
      ]);
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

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
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {group.map(renderRoutineCard)}
        </div>
      </SortableContext>
    </DndContext>
  );

  const unassignedRoutines = routines.filter((r) => !r.folder_id);
  const archivedCount = routines.filter((r) => r.is_archived).length;

  return (
    <div className="space-y-5">
      {/* Hevy-style minimal header */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2.5">
          <h1 className="text-[26px] leading-none font-bold tracking-tight text-white">
            {SECTION_LABELS[section]}
          </h1>
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label="Switch workout view"
                className="w-7 h-7 rounded-full bg-[#1C1C1E] hover:bg-[#2C2C2E] border border-white/[0.08] flex items-center justify-center text-[#D1D5DB] cursor-pointer transition-colors"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={8}
                className="z-50 min-w-[170px] rounded-xl bg-[#1C1C1E] border border-white/10 p-1 shadow-2xl text-sm text-[#E5E7EB]"
              >
                {(
                  [
                    { id: "routines", label: "Routines" },
                    { id: "exercises", label: "Exercises" },
                    { id: "history", label: "Workout History" },
                  ] as const
                ).map((item) => (
                  <DropdownMenu.Item
                    key={item.id}
                    onSelect={() => setSection(item.id)}
                    className={cn(
                      "px-3 py-2 rounded-lg cursor-pointer outline-none flex items-center justify-between",
                      section === item.id
                        ? "bg-[#1780EA]/20 text-[#60A5FA] font-semibold"
                        : "hover:bg-white/[0.06]"
                    )}
                  >
                    {item.label}
                  </DropdownMenu.Item>
                ))}
                <DropdownMenu.Separator className="h-px bg-white/[0.08] my-1" />
                <DropdownMenu.Item
                  onSelect={() => setShowArchived((v) => !v)}
                  className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] text-xs text-[#9CA3AF]"
                >
                  {showArchived ? "Hide archived routines" : "Show archived routines"}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          title="Refresh"
          className="p-2 rounded-full text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
        >
          <RefreshCw className={cn("w-5 h-5", refreshing && "animate-spin")} />
        </button>
      </div>

      {/* Full-width Hevy Start Empty Workout bar */}
      {activeWorkout ? (
        <button
          type="button"
          onClick={openSheet}
          className="w-full h-12 rounded-xl bg-[#1780EA] hover:bg-[#1470CC] px-4 flex items-center gap-2.5 text-[15px] font-semibold text-white cursor-pointer transition-colors"
        >
          <Play className="w-4 h-4 fill-white" />
          Resume Active Workout
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleStartRoutine()}
          className="w-full h-12 rounded-xl bg-[#141416] hover:bg-[#1C1C1E] border border-white/[0.08] px-4 flex items-center gap-2.5 text-[15px] font-medium text-white cursor-pointer transition-colors"
        >
          <Plus className="w-5 h-5 text-white stroke-[2]" />
          Start Empty Workout
        </button>
      )}

      {/* Subtle view switcher tabs when on Exercises or History */}
      {section !== "routines" && (
        <div className="flex items-center gap-1 rounded-xl bg-[#141416] border border-white/[0.06] p-1 w-fit">
          {(["routines", "exercises", "history"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setSection(t)}
              className={cn(
                "px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer",
                section === t
                  ? "bg-[#1780EA] text-white"
                  : "text-[#9CA3AF] hover:text-white"
              )}
            >
              {t}
            </button>
          ))}
        </div>
      )}

      {section === "routines" && (
        <div className="space-y-4">
          {/* Routines heading + New Folder icon */}
          <div className="flex items-center justify-between pt-1">
            <h2 className="text-[20px] font-bold tracking-tight text-white">Routines</h2>
            <button
              type="button"
              title="New Folder"
              onClick={() => {
                setEditingFolder(null);
                setFolderName("");
                setFolderModalOpen(true);
              }}
              className="p-2 rounded-lg text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
            >
              <FolderPlus className="w-5 h-5" />
            </button>
          </div>

          {/* 2-column Hevy action buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setEditingRoutine(null);
                setDefaultFolderId(null);
                setBuilderOpen(true);
              }}
              className="h-12 rounded-xl bg-[#141416] hover:bg-[#1C1C1E] border border-white/[0.08] px-3 flex items-center justify-center gap-2 text-[14px] font-medium text-white cursor-pointer transition-colors"
            >
              <ClipboardList className="w-[18px] h-[18px] text-[#E5E7EB]" />
              New Routine
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="h-12 rounded-xl bg-[#141416] hover:bg-[#1C1C1E] border border-white/[0.08] px-3 flex items-center justify-center gap-2 text-[14px] font-medium text-white cursor-pointer transition-colors"
            >
              <Download className="w-[18px] h-[18px] text-[#E5E7EB]" />
              Import Hevy
            </button>
          </div>

          {showArchived && (
            <div className="flex items-center justify-between text-xs text-[#9CA3AF] px-1">
              <span>Showing archived routines ({archivedCount})</span>
              <button
                type="button"
                onClick={() => setShowArchived(false)}
                className="text-[#60A5FA] hover:underline cursor-pointer"
              >
                Hide
              </button>
            </div>
          )}

          {folders.length === 0 && routines.length === 0 ? (
            <EmptyState
              icon={<Dumbbell className="w-6 h-6" />}
              title="No routines yet"
              description="Create folders like PPL Split or Upper/Lower, build a routine, or import straight from Hevy."
              action={
                <div className="flex gap-2">
                  <Button onClick={() => setBuilderOpen(true)}>
                    <Plus className="w-4 h-4" /> New Routine
                  </Button>
                  <Button variant="secondary" onClick={() => setImportOpen(true)}>
                    <Download className="w-4 h-4" /> Import Hevy
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-1">
              {folders.map((folder) => {
                const folderRoutines = routines.filter((r) => r.folder_id === folder.id);
                const isCollapsed = collapsed[folder.id] ?? false;
                return (
                  <div key={folder.id} className="space-y-2.5">
                    <div className="flex items-center justify-between py-2.5 px-1">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsed((p) => ({ ...p, [folder.id]: !(p[folder.id] ?? false) }))
                        }
                        className="flex items-center gap-2.5 text-[15px] font-medium text-[#9CA3AF] hover:text-white cursor-pointer transition-colors min-w-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                        )}
                        <span className="truncate">
                          {folder.name} ({folderRoutines.length})
                        </span>
                      </button>

                      <DropdownMenu.Root>
                        <DropdownMenu.Trigger asChild>
                          <button
                            type="button"
                            aria-label={`${folder.name} options`}
                            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                          >
                            <MoreHorizontal className="w-5 h-5" />
                          </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            align="end"
                            className="z-50 min-w-[170px] rounded-xl bg-[#1C1C1E] border border-white/10 p-1 shadow-2xl text-sm text-[#E5E7EB]"
                          >
                            <DropdownMenu.Item
                              onSelect={() => {
                                setEditingRoutine(null);
                                setDefaultFolderId(folder.id);
                                setBuilderOpen(true);
                              }}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2"
                            >
                              <Plus className="w-4 h-4" /> Add Routine
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              onSelect={() => {
                                setEditingFolder(folder);
                                setFolderName(folder.name);
                                setFolderModalOpen(true);
                              }}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2"
                            >
                              <Edit2 className="w-4 h-4" /> Rename Folder
                            </DropdownMenu.Item>
                            <DropdownMenu.Separator className="h-px bg-white/[0.08] my-1" />
                            <DropdownMenu.Item
                              onSelect={async () => {
                                await apiDelete(`/api/v1/routine-folders/${folder.id}`);
                                queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
                                queryClient.invalidateQueries({ queryKey: ["routines"] });
                                toast("Folder removed (routines preserved)", "info");
                              }}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-[#F43F5E]/15 text-[#FB7185] flex items-center gap-2"
                            >
                              <Trash2 className="w-4 h-4" /> Delete Folder
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    </div>

                    {!isCollapsed && (
                      folderRoutines.length === 0 ? (
                        <div className="text-xs text-[#6B7280] pl-7 pb-2">Empty folder.</div>
                      ) : (
                        <div className="pb-2">{renderRoutineGrid(folderRoutines)}</div>
                      )
                    )}
                  </div>
                );
              })}

              {unassignedRoutines.length > 0 && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setUnassignedCollapsed((v) => !v)}
                    className="flex items-center gap-2.5 py-2.5 px-1 text-[15px] font-medium text-[#9CA3AF] hover:text-white cursor-pointer transition-colors"
                  >
                    {unassignedCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#9CA3AF]" />
                    )}
                    My Routines ({unassignedRoutines.length})
                  </button>
                  {!unassignedCollapsed && (
                    <div className="pb-2">{renderRoutineGrid(unassignedRoutines)}</div>
                  )}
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

      <HevyRoutineImportModal
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => {
          queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
          queryClient.invalidateQueries({ queryKey: ["routines"] });
        }}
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
      <div
        className={cn(
          "rounded-2xl bg-[#141416] border border-white/[0.08] p-4 flex flex-col justify-between gap-3 hover:border-white/15 transition-colors h-full",
          r.is_archived && "opacity-60"
        )}
      >
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-1 min-w-0">
              <button
                type="button"
                title="Drag to reorder routine"
                className="mt-0.5 p-0.5 text-[#52525B] hover:text-white cursor-grab active:cursor-grabbing touch-none shrink-0"
                {...attributes}
                {...listeners}
              >
                <GripVertical className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-white truncate">{r.name}</h3>
                {r.is_archived && (
                  <div className="mt-0.5">
                    <Badge tone="amber">Archived</Badge>
                  </div>
                )}
              </div>
            </div>

            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label={`${r.name} menu`}
                  className="p-1 -mr-1 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] cursor-pointer shrink-0"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  className="z-50 min-w-[160px] rounded-xl bg-[#1C1C1E] border border-white/10 p-1 shadow-2xl text-sm text-[#E5E7EB]"
                >
                  <DropdownMenu.Item
                    onSelect={onEdit}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2"
                  >
                    <Edit2 className="w-4 h-4" /> Edit Routine
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={onDuplicate}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2"
                  >
                    <Copy className="w-4 h-4" /> Duplicate
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={onToggleArchive}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-white/[0.06] flex items-center gap-2"
                  >
                    <Archive className="w-4 h-4" /> {r.is_archived ? "Unarchive" : "Archive"}
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="h-px bg-white/[0.08] my-1" />
                  <DropdownMenu.Item
                    onSelect={onDelete}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-[#F43F5E]/15 text-[#FB7185] flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" /> Delete
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>

          <p className="text-xs text-[#8E8E93] line-clamp-2 pl-5">
            {r.exercises.length === 0
              ? "No exercises yet"
              : r.exercises.map((e) => e.exercise_name).join(", ")}
          </p>
        </div>

        <button
          type="button"
          onClick={onStart}
          className="w-full h-10 rounded-xl bg-[#1780EA] hover:bg-[#1470CC] text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          Start Routine
        </button>
      </div>
    </div>
  );
}
