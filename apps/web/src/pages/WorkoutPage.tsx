import { PrLine } from "../components/workout/PrLine";
import { SetTypeMark, setTypeCls } from "../components/workout/SetTypeMark";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  pointerWithin,
  MeasuringStrategy,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Copy,
  Download,
  Dumbbell,
  Edit2,
  FolderInput,
  FolderPlus,
  GripVertical,
  Heart,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  Trophy,
  Upload,
} from "lucide-react";
import {
  EQUIPMENT_LABELS,
  MUSCLE_GROUPS,
  MUSCLE_GROUP_LABELS,
  SUPERSET_COLORS,
  formatDuration,
  formatWeight,
  type MuscleGroup,
} from "@anvil/shared";
import { RotationCard } from "../components/rotation/RotationCard";
import { cardFromWorkout } from "../lib/share-card";
import { ShareCardModal } from "../components/social/ShareCardModal";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../lib/api";
import type { Exercise, Routine, RoutineFolder, Workout } from "../lib/types";
import { useActiveWorkoutStore } from "../stores/active-workout-store";
import { workoutTime } from "../lib/local-day";
import { useAuthStore } from "../stores/auth-store";
import { HeartRateTimelineChart } from "../components/workout/HeartRateTimelineChart";
import {
  ConfirmModal,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Label,
  Modal,
  PageHeader,
  SegmentedTabs,
  SelectNative,
  cn,
  useToast,
} from "../components/ui/primitives";
import { RoutineBuilderModal } from "../components/workout/RoutineBuilderModal";
import { HevyRoutineImportModal } from "../components/workout/HevyRoutineImportModal";
import { ExerciseThumbnail } from "../components/workout/ExerciseMedia";
import { EditWorkoutModal } from "../components/workout/EditWorkoutModal";

const OPEN_FOLDERS_KEY = "anvil_open_routine_folders_v1";

function loadOpenFolders(): Record<string, boolean> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(OPEN_FOLDERS_KEY) ?? "{}");
    return raw && typeof raw === "object" ? (raw as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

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
  // Folders start closed; the ones the user opened stay open, also after a restart
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>(loadOpenFolders);
  const setFolderOpen = (id: string, open: boolean) => {
    const next = { ...openFolders, [id]: open };
    setOpenFolders(next);
    try {
      localStorage.setItem(OPEN_FOLDERS_KEY, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the choice still holds until the page is left
    }
  };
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
  const [histSearch, setHistSearch] = useState("");
  const [histFilter, setHistFilter] = useState<"all" | "prs" | MuscleGroup>("all");
  const [shareWorkout, setShareWorkout] = useState<Workout | null>(null);
  const [editWorkout, setEditWorkout] = useState<Workout | null>(null);
  const { data: hevySettings } = useQuery({
    queryKey: ["settings", "hevy"],
    queryFn: () => apiGet<{ enabled: boolean; has_key: boolean }>("/api/v1/settings/hevy"),
    staleTime: 60_000,
  });
  const [deleteWorkout, setDeleteWorkout] = useState<Workout | null>(null);
  const removeWorkout = async (w: Workout) => {
    try {
      await apiDelete(`/api/v1/workouts/${w.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not delete workout", "error");
      return;
    }
    queryClient.setQueriesData<{ workouts?: Array<{ id: string }> }>(
      { queryKey: ["workouts"] },
      (old) =>
        old && Array.isArray(old.workouts)
          ? { ...old, workouts: old.workouts.filter((x) => x.id !== w.id) }
          : old
    );
    queryClient.invalidateQueries({ queryKey: ["workouts"] });
    queryClient.invalidateQueries({ queryKey: ["analytics"] });
    toast("Workout deleted & PRs updated", "info");
  };
  const [deleteRoutine, setDeleteRoutine] = useState<Routine | null>(null);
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
    queryFn: () => apiGet<{ workouts: Workout[] }>("/api/v1/workouts?limit=100"),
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

  const historyFilters = useMemo(() => {
    const muscles = new Map<string, number>();
    for (const w of historyData?.workouts ?? [])
      for (const e of w.exercises) muscles.set(e.primary_muscle, (muscles.get(e.primary_muscle) ?? 0) + 1);
    const top = Array.from(muscles.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([m]) => m as MuscleGroup);
    return [
      { id: "all" as const, label: "All" },
      { id: "prs" as const, label: "With PRs" },
      ...top.map((m) => ({ id: m, label: MUSCLE_GROUP_LABELS[m] })),
    ];
  }, [historyData]);

  const filteredHistory = useMemo(() => {
    const q = histSearch.trim().toLowerCase();
    return (historyData?.workouts ?? []).filter((w) => {
      if (histFilter === "prs" && w.personal_records.length === 0) return false;
      if (histFilter !== "all" && histFilter !== "prs" && !w.exercises.some((e) => e.primary_muscle === histFilter)) return false;
      if (!q) return true;
      return w.title.toLowerCase().includes(q) || w.exercises.some((e) => e.exercise_name.toLowerCase().includes(q));
    });
  }, [historyData, histSearch, histFilter]);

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

  const [dragOverContainer, setDragOverContainer] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null);

  const containerOf = (id: string): string | null => {
    if (id.startsWith("folder:")) return id.slice(7);
    const r = routines.find((x) => x.id === id);
    return r ? (r.folder_id ?? "none") : null;
  };

  const collision: CollisionDetection = (args) => {
    const hits = pointerWithin(args);
    const cards = hits.filter((h) => !String(h.id).startsWith("folder:"));
    if (cards.length) return cards;
    if (hits.length) return hits;
    return closestCenter(args);
  };

  const handleDragOver = (e: DragOverEvent) => {
    setDragOverContainer(e.over ? containerOf(String(e.over.id)) : null);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setDragging(false);
    setDragOverContainer(null);
    setDraggingFolderId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId.startsWith("folder:")) {
      const from = folders.findIndex((f) => `folder:${f.id}` === activeId);
      const overContainer = containerOf(overId);
      const to = folders.findIndex((f) => f.id === overContainer);
      if (from < 0 || to < 0 || from === to) return;
      const next = arrayMove(folders, from, to);
      try {
        await apiPut("/api/v1/routine-folders/reorder", {
          items: next.map((f, idx) => ({ id: f.id, sort_order: idx })),
        });
        await queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed to reorder folders", "error");
      }
      return;
    }
    const from = containerOf(activeId);
    const to = containerOf(overId);
    const moving = routines.find((r) => r.id === activeId);
    if (!moving || from === null || to === null) return;
    const inContainer = (c: string) =>
      routines.filter((r) => (r.folder_id ?? "none") === c && r.id !== activeId);
    const target = inContainer(to);
    let insertAt = target.length;
    if (!overId.startsWith("folder:")) {
      const overIdx = target.findIndex((r) => r.id === overId);
      if (overIdx >= 0) {
        if (from === to) {
          const group = routines.filter((r) => (r.folder_id ?? "none") === from);
          const oldI = group.findIndex((r) => r.id === activeId);
          const newI = group.findIndex((r) => r.id === overId);
          insertAt = newI > oldI ? overIdx + 1 : overIdx;
        } else insertAt = overIdx;
      }
    } else if (from === to) return;
    const folderId = to === "none" ? null : to;
    const next = [...target.slice(0, insertAt), moving, ...target.slice(insertAt)];
    try {
      await apiPut("/api/v1/routines/reorder", {
        items: next.map((r, idx) => ({ id: r.id, sort_order: idx, folder_id: folderId })),
      });
      await queryClient.invalidateQueries({ queryKey: ["routines"] });
      if (from !== to) {
        const name = folderId ? folders.find((f) => f.id === folderId)?.name : "My Routines";
        toast(`Moved to ${name ?? "folder"}`, "success");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to move routine", "error");
    }
  };

  const moveFolder = async (folder: RoutineFolder, dir: -1 | 1) => {
    const i = folders.findIndex((f) => f.id === folder.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= folders.length) return;
    const next = arrayMove(folders, i, j);
    try {
      await apiPut("/api/v1/routine-folders/reorder", {
        items: next.map((f, idx) => ({ id: f.id, sort_order: idx })),
      });
      await queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to reorder folders", "error");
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
      folders={folders}
      onMoveToFolder={async (folderId) => {
        try {
          const siblings = routines.filter((x) => (x.folder_id ?? null) === folderId && x.id !== r.id);
          await apiPut("/api/v1/routines/reorder", {
            items: [{ id: r.id, sort_order: siblings.length, folder_id: folderId }],
          });
          await queryClient.invalidateQueries({ queryKey: ["routines"] });
          toast(folderId ? "Moved to folder" : "Removed from folder", "success");
        } catch (err) {
          toast(err instanceof Error ? err.message : "Failed to move routine", "error");
        }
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
      onDelete={() => setDeleteRoutine(r)}
    />
  );

  const renderRoutineGrid = (group: Routine[]) => (
    <SortableContext items={group.map((r) => r.id)} strategy={rectSortingStrategy}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {group.map(renderRoutineCard)}
      </div>
    </SortableContext>
  );

  const unassignedRoutines = routines.filter((r) => !r.folder_id);
  // Without any folders this list is all there is, so it starts open
  const unassignedCollapsed = !(openFolders.none ?? folders.length === 0);
  const archivedCount = routines.filter((r) => r.is_archived).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Workout" />
      <ConfirmModal
        open={deleteWorkout !== null}
        onOpenChange={(o) => !o && setDeleteWorkout(null)}
        title="Delete this workout?"
        description={`"${deleteWorkout?.title ?? ""}" and its sets are removed for good, and your records are recalculated.`}
        onConfirm={async () => {
          if (deleteWorkout) await removeWorkout(deleteWorkout);
        }}
      />
      <ConfirmModal
        open={deleteRoutine !== null}
        onOpenChange={(o) => !o && setDeleteRoutine(null)}
        title="Delete this routine?"
        description={`"${deleteRoutine?.name ?? ""}" is removed for good. Workouts you logged with it stay in your history.`}
        onConfirm={async () => {
          if (!deleteRoutine) return;
          try {
            await apiDelete(`/api/v1/routines/${deleteRoutine.id}`);
            queryClient.invalidateQueries({ queryKey: ["routines"] });
            toast("Routine deleted", "info");
          } catch (err) {
            toast(err instanceof Error ? err.message : "Could not delete routine", "error");
          }
        }}
      />

      <RotationCard compact />

      <SegmentedTabs
        items={[
          { id: "routines", label: "Routines" },
          { id: "exercises", label: "Exercises" },
          { id: "history", label: "History" },
        ]}
        value={section}
        onChange={(next) => {
          setSection(next);
          setExSearch("");
          setHistSearch("");
        }}
      />

      {/* Full-width Start Empty Workout bar */}
      {activeWorkout ? (
        <button
          type="button"
          onClick={openSheet}
          className="w-full h-11 rounded-xl bg-primary hover:bg-primary-hover px-4 flex items-center justify-center gap-2 text-sm font-semibold text-on-primary cursor-pointer transition-colors "
        >
          <Play className="w-4 h-4 fill-ink" />
          Resume Active Workout
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleStartRoutine()}
          className="w-full h-11 rounded-xl bg-surface hover:bg-raised px-4 flex items-center gap-2.5 text-sm font-medium text-ink cursor-pointer transition-colors"
        >
          <Plus className="w-4 h-4 text-ink-soft stroke-[2.25]" />
          Start Empty Workout
        </button>
      )}

      {section === "routines" && (
        <div className="space-y-3.5">
          {/* Routines heading + New Folder + archived toggle */}
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold tracking-tight text-ink">Routines</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleRefresh()}
                title="Refresh"
                aria-label="Refresh workouts and routines"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-ink/[0.06] cursor-pointer transition-colors"
              >
                <RefreshCw className={cn("w-4 h-4", refreshing && "animate-spin")} />
              </button>
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className={cn(
                  "px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                  showArchived
                    ? "bg-ink/10 text-ink-soft"
                    : "text-ink-muted hover:text-ink hover:bg-ink/[0.06]"
                )}
              >
                {showArchived ? `Archived (${archivedCount})` : "Archived"}
              </button>
              <button
                type="button"
                title="New Folder"
                aria-label="New Folder"
                onClick={() => {
                  setEditingFolder(null);
                  setFolderName("");
                  setFolderModalOpen(true);
                }}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-ink-muted hover:text-ink hover:bg-ink/[0.06] cursor-pointer transition-colors"
              >
                <FolderPlus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 2-column action buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setEditingRoutine(null);
                setDefaultFolderId(null);
                setBuilderOpen(true);
              }}
              className="h-11 rounded-xl bg-surface hover:bg-raised px-3 flex items-center justify-center gap-2 text-sm font-medium text-ink cursor-pointer transition-colors"
            >
              <ClipboardList className="w-4 h-4 text-ink-soft" />
              New Routine
            </button>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="h-11 rounded-xl bg-surface hover:bg-raised px-3 flex items-center justify-center gap-2 text-sm font-medium text-ink cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4 text-ink-soft" />
              Import
            </button>
          </div>

          {folders.length === 0 && routines.length === 0 ? (
            <EmptyState
              icon={<Dumbbell className="w-6 h-6" />}
              title="No routines yet"
              description="Tap New Routine or Import above to add structured routines with supersets and rest timers."
            />
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={collision}
              measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
              onDragStart={(e: DragStartEvent) => {
                const id = String(e.active.id);
                setDragging(true);
                setDraggingFolderId(id.startsWith("folder:") ? id.slice(7) : null);
              }}
              onDragOver={handleDragOver}
              onDragCancel={() => {
                setDraggingFolderId(null);
                setDragging(false);
                setDragOverContainer(null);
              }}
              onDragEnd={(e) => void handleDragEnd(e)}
            >
            <div className="space-y-1">
              <SortableContext items={folders.map((f) => `folder:${f.id}`)} strategy={verticalListSortingStrategy}>
              {folders.map((folder) => {
                const folderRoutines = routines.filter((r) => r.folder_id === folder.id);
                const isCollapsed = !openFolders[folder.id];
                return (
                  <DropSection key={folder.id} id={`folder:${folder.id}`} sortable active={dragOverContainer === folder.id}>
                    {(handle) => (
                    <>
                    <div className="flex items-center justify-between py-2.5 px-1">
                      <button
                        type="button"
                        title="Hold and drag to reorder folder"
                        className="p-1 mr-1 text-ink-faint hover:text-ink cursor-grab active:cursor-grabbing touch-none shrink-0"
                        {...handle}
                      >
                        <GripVertical className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() => setFolderOpen(folder.id, isCollapsed)}
                        className="flex flex-1 items-center gap-2.5 text-left text-sm font-medium text-ink-muted hover:text-ink cursor-pointer transition-colors min-w-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-ink-muted shrink-0" />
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
                            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-ink/[0.08] cursor-pointer"
                          >
                            <MoreHorizontal className="w-5 h-5" />
                          </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            align="end"
                            className="z-50 min-w-[170px] rounded-xl bg-raised border border-ink/10 p-1 shadow-2xl text-sm text-ink-soft"
                          >
                            <DropdownMenu.Item
                              onSelect={() => {
                                setEditingRoutine(null);
                                setDefaultFolderId(folder.id);
                                setBuilderOpen(true);
                              }}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2"
                            >
                              <Plus className="w-4 h-4" /> Add Routine
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              onSelect={() => {
                                setEditingFolder(folder);
                                setFolderName(folder.name);
                                setFolderModalOpen(true);
                              }}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2"
                            >
                              <Edit2 className="w-4 h-4" /> Rename Folder
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              disabled={folders.indexOf(folder) === 0}
                              onSelect={() => void moveFolder(folder, -1)}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2 data-[disabled]:opacity-40"
                            >
                              <ArrowUp className="w-4 h-4" /> Move up
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              disabled={folders.indexOf(folder) === folders.length - 1}
                              onSelect={() => void moveFolder(folder, 1)}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2 data-[disabled]:opacity-40"
                            >
                              <ArrowDown className="w-4 h-4" /> Move down
                            </DropdownMenu.Item>
                            <DropdownMenu.Separator className="h-px bg-ink/[0.08] my-1" />
                            <DropdownMenu.Item
                              onSelect={async () => {
                                await apiDelete(`/api/v1/routine-folders/${folder.id}`);
                                queryClient.invalidateQueries({ queryKey: ["routine-folders"] });
                                queryClient.invalidateQueries({ queryKey: ["routines"] });
                                toast("Folder removed (routines preserved)", "info");
                              }}
                              className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-danger/15 text-danger flex items-center gap-2"
                            >
                              <Trash2 className="w-4 h-4" /> Delete Folder
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    </div>

                    {!isCollapsed && draggingFolderId !== folder.id && (
                      folderRoutines.length === 0 ? (
                        <div className="text-xs text-ink-faint pl-7 pb-2">Empty folder.</div>
                      ) : (
                        <div className="pb-2">{renderRoutineGrid(folderRoutines)}</div>
                      )
                    )}
                    </>
                    )}
                  </DropSection>
                );
              })}
              </SortableContext>

              {(unassignedRoutines.length > 0 || (dragging && folders.length > 0)) && (
                <DropSection id="folder:none" active={dragOverContainer === "none"}>
                  <button
                    type="button"
                    aria-expanded={!unassignedCollapsed}
                    onClick={() => setFolderOpen("none", unassignedCollapsed)}
                    className="flex items-center gap-2.5 py-2.5 px-1 text-sm font-medium text-ink-muted hover:text-ink cursor-pointer transition-colors"
                  >
                    {unassignedCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-ink-muted" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-ink-muted" />
                    )}
                    My Routines ({unassignedRoutines.length})
                  </button>
                  {!unassignedCollapsed && (
                    <div className="pb-2">{renderRoutineGrid(unassignedRoutines)}</div>
                  )}
                </DropSection>
              )}
            </div>
            </DndContext>
          )}
        </div>
      )}

      {section === "exercises" && (
        <div className="space-y-3">
          <div className="grid sm:grid-cols-[1fr_220px] gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(exercisesData?.exercises ?? []).map((ex) => (
              <button
                key={ex.id}
                onClick={() => onOpenExerciseDetail(ex.id)}
                className="flex min-w-0 items-center gap-3 text-left rounded-xl bg-surface p-3 hover:border-ink/40 hover:bg-raised transition-colors cursor-pointer"
              >
                <ExerciseThumbnail name={ex.name} slug={ex.slug} imageUrls={ex.image_urls} className="w-11 h-11" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-ink truncate">{ex.name}</div>
                    {ex.is_custom && <Badge tone="cyan">Custom</Badge>}
                  </div>
                  <div className="text-xs text-ink-muted mt-0.5 truncate">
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
          <EditWorkoutModal
            workout={editWorkout}
            open={editWorkout !== null}
            onOpenChange={(o) => !o && setEditWorkout(null)}
          />
          <ShareCardModal
            open={shareWorkout !== null}
            onOpenChange={(o) => !o && setShareWorkout(null)}
            data={shareWorkout ? cardFromWorkout(shareWorkout, unit) : null}
          />
          {(historyData?.workouts ?? []).length > 0 && (
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="w-4 h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={histSearch}
                    onChange={(e) => setHistSearch(e.target.value)}
                    placeholder="Search workouts or exercises..."
                    className="h-10 w-full rounded-xl bg-surface pl-9 pr-3 text-sm text-ink placeholder-ink-faint focus:outline-none focus:ring-1 focus:ring-ink/40"
                  />
                </div>
                <SelectNative
                  aria-label="Filter workouts"
                  value={histFilter}
                  onChange={(e) => setHistFilter(e.target.value as typeof histFilter)}
                  className="h-10 w-auto max-w-[9.5rem] shrink-0 rounded-xl py-0 pl-3 pr-8 text-sm"
                >
                  {historyFilters.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </SelectNative>
              </div>
              {filteredHistory.length === 0 && <p className="py-6 text-center text-sm text-ink-faint">No workouts match.</p>}
            </div>
          )}
          {(historyData?.workouts ?? []).length === 0 ? (
            <EmptyState
              icon={<Dumbbell className="w-6 h-6" />}
              title="No completed workouts yet"
              description="Start a workout above and complete your first session to see PRs and history here."
            />
          ) : (
            filteredHistory.map((w) => {
              const isExpanded = expandedWorkouts[w.id] ?? false;
              return (
                <Card key={w.id} className="overflow-hidden">
                  <div className="p-4 space-y-2.5">
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedWorkouts((prev) => ({ ...prev, [w.id]: !isExpanded }))
                        }
                        className="text-left min-w-0 w-full cursor-pointer group"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <h3 className="text-sm font-semibold text-ink group-hover:text-ink-soft truncate">
                            {w.title}
                          </h3>
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-ink-faint shrink-0" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-ink-faint shrink-0" />
                          )}
                        </div>
                        <div className="text-xs text-ink-faint">
                          {workoutTime(w.end_time ?? w.start_time, w)}
                        </div>
                        {w.description && (
                          <p className="text-xs text-ink-muted mt-1 whitespace-pre-line">{w.description}</p>
                        )}
                      </button>
                      <div className="flex items-center gap-1 flex-wrap -ml-1.5">
                        {w.personal_records.length > 0 && (
                          <Badge tone="amber" className="ml-1.5">
                            <Trophy className="w-3 h-3" /> {w.personal_records.length} PR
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
                          <RotateCcw className="w-3.5 h-3.5 text-success" />
                        </Button>
                        {hevySettings?.has_key && w.hevy_sync_status !== "synced" && (
                          <Button
                            size="icon"
                            variant="ghost"
                            title={w.hevy_sync_status === "failed" ? `Retry sending to Hevy (${w.hevy_sync_error ?? "failed"})` : "Send to Hevy"}
                            onClick={async () => {
                              try {
                                const r = await apiPost<{ hevy: { status: string; error?: string | null } }>(
                                  `/api/v1/workouts/${w.id}/hevy-sync`,
                                  {}
                                );
                                queryClient.invalidateQueries({ queryKey: ["workouts"] });
                                if (r.hevy.status === "synced") toast("Sent to Hevy", "success");
                                else toast(`Hevy: ${r.hevy.error ?? "failed"}`, "error");
                              } catch (err) {
                                toast(err instanceof Error ? err.message : "Could not send to Hevy", "error");
                              }
                            }}
                          >
                            <Upload className={cn("w-3.5 h-3.5", w.hevy_sync_status === "failed" ? "text-danger" : "text-ink-muted")} />
                          </Button>
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Edit workout"
                          onClick={() => setEditWorkout(w)}
                        >
                          <Edit2 className="w-3.5 h-3.5 text-ink-muted" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Share card"
                          onClick={() => setShareWorkout(w)}
                        >
                          <Share2 className="w-3.5 h-3.5 text-ink-muted" />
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
                          <BookmarkPlus className="w-3.5 h-3.5 text-ink-soft" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Delete workout"
                          onClick={() => setDeleteWorkout(w)}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-danger" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-ink-muted tabular-nums">
                      <div className="flex items-center gap-3 flex-wrap">
                        <span>{formatDuration(w.duration_seconds)}</span>
                        <span>
                          {Math.round(formatWeight(w.total_volume_kg, unit)).toLocaleString()} {unit}
                        </span>
                        <span>{w.total_sets} sets</span>
                        {w.avg_heart_rate_bpm ? (
                          <span className="inline-flex items-center gap-1 text-heart">
                            <Heart className="w-3 h-3 fill-heart text-heart" />
                            {w.avg_heart_rate_bpm}
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedWorkouts((prev) => ({ ...prev, [w.id]: !isExpanded }))
                        }
                        className="font-sans text-xs font-medium text-ink-soft hover:text-ink-soft cursor-pointer shrink-0"
                      >
                        {isExpanded ? "Hide sets" : "View sets"}
                      </button>
                    </div>

                    {!isExpanded && (
                      <div className="text-xs text-ink-soft flex flex-wrap gap-1.5">
                        {w.exercises.map((e) => {
                          const completed = e.sets.filter((s) => s.is_completed);
                          const totalDistKm = completed.reduce((s, st) => s + (st.distance_km ?? 0), 0);
                          return (
                            <span
                              key={e.id ?? `${e.exercise_id}-${e.order_index}`}
                              className="inline-flex items-center gap-1 rounded-md bg-well border border-ink/[0.06] px-2 py-0.5 text-xs"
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

                  {isExpanded && (w.avg_heart_rate_bpm || (w.heart_rate_samples?.length ?? 0) > 0) && (
                    <div className="px-4 pb-3 border-t border-ink/[0.06] pt-3 bg-well/40">
                      <HeartRateTimelineChart
                        avgBpm={w.avg_heart_rate_bpm}
                        maxBpm={w.max_heart_rate_bpm}
                        minBpm={w.min_heart_rate_bpm}
                        activeCaloriesKcal={w.active_calories_kcal}
                        deviceName={w.wear_device_name}
                        startTime={w.start_time}
                        durationSeconds={w.duration_seconds}
                        samples={w.heart_rate_samples}
                        timeline={w.exercise_timeline}
                        compact
                      />
                    </div>
                  )}

                  {isExpanded && (
                    <div className="border-t border-ink/[0.06] bg-well/60 divide-y divide-ink/[0.05]">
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
                                <span className="text-xs font-semibold text-ink-soft group-hover:underline truncate">
                                  {e.exercise_name}
                                </span>
                                {hasSs && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-xs font-bold text-ink shrink-0 leading-none"
                                    style={{ backgroundColor: ssColor }}
                                  >
                                    SS {String.fromCharCode(65 + e.superset_id!)}
                                  </span>
                                )}
                              </button>
                              <span className="text-xs text-ink-faint font-mono shrink-0">
                                {e.sets.length} set{e.sets.length === 1 ? "" : "s"}
                              </span>
                            </div>
                            {w.exercises.find((x) => x.exercise_id === e.exercise_id) === e && (
                              <PrLine
                                prs={w.personal_records.filter((p) => !p.workout_set_id && p.exercise_id === e.exercise_id)}
                                unit={unit}
                              />
                            )}
                            {e.notes && (
                              <p className="text-xs text-ink-muted italic">{e.notes}</p>
                            )}
                            <div className="space-y-1">
                              {e.sets.map((s, sIdx) => {
                                if (s.set_type !== "warmup") workingNum++;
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
                                        "h-5 w-6 rounded flex items-center justify-center text-xs font-bold",
                                        setTypeCls(s.set_type, "text-ink-soft bg-ink/[0.06]")
                                      )}
                                    >
                                      <SetTypeMark type={s.set_type} number={workingNum} className="h-3.5 w-3.5" />
                                    </span>
                                    <div className="text-ink-soft">
                                      {metricText}
                                      <PrLine
                                        prs={w.personal_records.filter((p) => s.id && p.workout_set_id === s.id)}
                                        unit={unit}
                                        className="mt-0.5 font-sans"
                                      />
                                    </div>
                                    <span className="text-xs text-ink-faint">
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

function DropSection({
  id,
  active,
  children,
  sortable = false,
}: {
  id: string;
  active: boolean;
  children: React.ReactNode | ((handle: Record<string, unknown>) => React.ReactNode);
  sortable?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: sortable ? false : { draggable: true },
  });
  const handle = sortable ? { ...attributes, ...listeners } : {};
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "space-y-2.5 rounded-2xl transition-shadow",
        active && "ring-2 ring-ink/40 bg-accent/[0.04]",
        isDragging && "opacity-80 z-10 relative bg-canvas shadow-2xl"
      )}
    >
      {typeof children === "function" ? children(handle) : children}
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
  folders,
  onMoveToFolder,
}: {
  folders: RoutineFolder[];
  onMoveToFolder: (folderId: string | null) => void;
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
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div ref={setNodeRef} style={style} className={cn(isDragging && "opacity-75 z-10")}>
      <div
        className={cn(
          "rounded-2xl bg-surface p-4 flex flex-col justify-between gap-3 hover:border-ink/[0.14] transition-colors h-full",
          r.is_archived && "opacity-60"
        )}
      >
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-1 min-w-0">
              <button
                type="button"
                title="Drag to reorder routine"
                className="mt-0.5 p-0.5 text-ink-faint hover:text-ink cursor-grab active:cursor-grabbing touch-none shrink-0"
                {...attributes}
                {...listeners}
              >
                <GripVertical className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-ink truncate">{r.name}</h3>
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
                  className="p-1 -mr-1 rounded-lg text-ink-muted hover:text-ink hover:bg-ink/[0.08] cursor-pointer shrink-0"
                >
                  <MoreHorizontal className="w-5 h-5" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  className="z-50 min-w-[160px] rounded-xl bg-raised border border-ink/10 p-1 shadow-2xl text-sm text-ink-soft"
                >
                  <DropdownMenu.Item
                    onSelect={onEdit}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2"
                  >
                    <Edit2 className="w-4 h-4" /> Edit Routine
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={onDuplicate}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2"
                  >
                    <Copy className="w-4 h-4" /> Duplicate
                  </DropdownMenu.Item>
                  <DropdownMenu.Sub>
                    <DropdownMenu.SubTrigger
                      className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2"
                    >
                      <FolderInput className="w-4 h-4" /> Move to folder
                    </DropdownMenu.SubTrigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.SubContent
                        sideOffset={6}
                        className="z-50 min-w-[160px] max-h-64 overflow-y-auto rounded-xl bg-raised border border-ink/10 p-1 shadow-2xl text-sm text-ink-soft"
                      >
                        {[{ id: null as string | null, name: "No folder" }, ...folders].map((f) => (
                          <DropdownMenu.Item
                            key={f.id ?? "none"}
                            disabled={(r.folder_id ?? null) === f.id}
                            onSelect={() => onMoveToFolder(f.id)}
                            className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] data-[disabled]:opacity-40 data-[disabled]:cursor-default"
                          >
                            {f.name}
                          </DropdownMenu.Item>
                        ))}
                      </DropdownMenu.SubContent>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Sub>
                  <DropdownMenu.Item
                    onSelect={onToggleArchive}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-ink/[0.06] flex items-center gap-2"
                  >
                    <Archive className="w-4 h-4" /> {r.is_archived ? "Unarchive" : "Archive"}
                  </DropdownMenu.Item>
                  <DropdownMenu.Separator className="h-px bg-ink/[0.08] my-1" />
                  <DropdownMenu.Item
                    onSelect={onDelete}
                    className="px-3 py-2 rounded-lg cursor-pointer outline-none hover:bg-danger/15 text-danger flex items-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" /> Delete
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>

          <p className="text-xs text-ink-muted line-clamp-2 pl-5">
            {r.exercises.length === 0
              ? "No exercises yet"
              : r.exercises.map((e) => e.exercise_name).join(", ")}
          </p>
        </div>

        <button
          type="button"
          onClick={onStart}
          className="w-full h-11 rounded-xl bg-ink/[0.07] hover:bg-ink/[0.11] text-ink text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors press"
        >
          Start Routine
        </button>
      </div>
    </div>
  );
}
