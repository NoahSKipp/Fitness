import { defaultMealSlot } from "../lib/meal-slot";
import { useEffect, useState } from "react";
import { ProgressPhotosModal } from "../components/nutrition/ProgressPhotosModal";
import { useModeFlags, widgetAllowed } from "../lib/app-mode";
import { WatchWorkoutPrompt } from "../components/dashboard/WatchWorkoutPrompt";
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
  Activity,
  ArrowDown,
  ArrowUp,
  Award,
  Columns2,
  Droplets,
  Dumbbell,
  Flame,
  Footprints,
  GripVertical,
  HeartPulse,
  Moon,
  Play,
  Plus,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Square,
  Users,
  X,
} from "lucide-react";
import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  MUSCLE_GROUP_LABELS,
  formatDuration,
  formatWeight,
  mlToOz,
  todayIsoDate,
  type MuscleGroup,
} from "@anvil/shared";
import { apiGet, apiPost, apiPut } from "../lib/api";
import { useBackHandler } from "../lib/back-navigation";
import { maybeAutoWriteHydration } from "../lib/health-connect";
import type {
  BodyMetric,
  DashboardWidgetConfig,
  DayNutrition,
  HealthConnectSummary,
  Routine,
  SocialPost,
  Workout,
} from "../lib/types";
import { useAuthStore } from "../stores/auth-store";
import { useActiveWorkoutStore } from "../stores/active-workout-store";
import { Badge, Button, Card, Modal, Skeleton, cn, useToast } from "../components/ui/primitives";
import { MacroRings } from "../components/nutrition/MacroRings";
import { RotationCard } from "../components/rotation/RotationCard";
import { AiMealParserModal } from "../components/nutrition/AiMealParserModal";
import { UserAvatar, type NavTab } from "../components/layout/AppShell";
import {
  DASHBOARD_WIDGETS,
  DASHBOARD_PRESETS,
  DEFAULT_DASHBOARD_LAYOUT,
  layoutFromPreset,
  WIDGET_META_MAP,
  resolveDashboardLayout,
} from "../components/dashboard/widget-registry";

interface DashboardAnalytics {
  total_workouts: number;
  total_volume_kg: number;
  current_streak_days: number;
  calendar_activity: Array<{ date: string; workout_count: number; volume_kg: number }>;
  muscle_distribution: Array<{
    muscle_group: string;
    total_sets: number;
    weekly_sets: number;
    total_volume_kg: number;
  }>;
  recent_prs: Array<{
    id: string;
    exercise_name: string;
    record_type: string;
    value: number;
    previous_value: number | null;
    achieved_at: string;
  }>;
}

function SortableWidgetShell({
  config,
  index,
  totalVisible,
  customizing,
  onMoveUp,
  onMoveDown,
  onToggleSize,
  onRemove,
  children,
}: {
  config: DashboardWidgetConfig;
  index: number;
  totalVisible: number;
  customizing: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onToggleSize: () => void;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const meta = WIDGET_META_MAP[config.id];
  const isFull = config.size === "full";
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: config.id,
    disabled: !customizing,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        isFull ? "lg:col-span-2" : "lg:col-span-1",
        isDragging && "z-30 opacity-85"
      )}
    >
      {customizing ? (
        <div className="rounded-2xl border border-accent/45 bg-[#0d0c0a]/90 overflow-hidden shadow-lg shadow-accent/10">
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-accent/12 border-b border-accent/25">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                aria-label={`Drag ${meta?.title ?? config.id}`}
                className="p-1 text-accent-soft hover:text-white cursor-grab active:cursor-grabbing touch-none shrink-0"
                {...attributes}
                {...listeners}
              >
                <GripVertical className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-white truncate">
                {meta?.title ?? config.id}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onMoveUp}
                disabled={index === 0}
                aria-label="Move widget up"
                className="p-1 rounded text-[#a39a91] hover:text-white hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={index >= totalVisible - 1}
                aria-label="Move widget down"
                className="p-1 rounded text-[#a39a91] hover:text-white hover:bg-white/10 disabled:opacity-30 cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleSize}
                title={isFull ? "Switch to half width" : "Switch to full width"}
                aria-label="Toggle widget width"
                className="hidden lg:inline-flex p-1 rounded text-accent-soft hover:text-white hover:bg-white/10 cursor-pointer"
              >
                {isFull ? <Columns2 className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={onRemove}
                aria-label={`Remove ${meta?.title ?? config.id}`}
                className="p-1 rounded text-[#FB7185] hover:text-white hover:bg-[#F43F5E]/20 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="p-1.5 pointer-events-none opacity-90">{children}</div>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

export function DashboardPage({
  onNavigate,
  onOpenAiMeal,
  onOpenQuickWeight,
  customizing: customizingProp,
  onCustomizingChange,
}: {
  onNavigate: (tab: NavTab) => void;
  onOpenAiMeal?: () => void;
  onOpenQuickWeight?: () => void;
  customizing?: boolean;
  onCustomizingChange?: (v: boolean) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const weightUnit = user?.weight_unit ?? "kg";
  const waterUnit = user?.water_unit ?? "ml";
  const today = todayIsoDate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { startWorkout } = useActiveWorkoutStore();

  const [aiOpenLocal, setAiOpenLocal] = useState(false);
  const [localCustomizing, setLocalCustomizing] = useState(false);
  const customizing = customizingProp ?? localCustomizing;
  const setCustomizing = (v: boolean) => {
    if (onCustomizingChange) onCustomizingChange(v);
    else setLocalCustomizing(v);
  };
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [layout, setLayout] = useState<DashboardWidgetConfig[]>(() =>
    resolveDashboardLayout(user?.dashboard_layout)
  );

  useEffect(() => {
    setLayout(resolveDashboardLayout(user?.dashboard_layout));
  }, [user?.dashboard_layout]);

  useBackHandler(customizing && !addModalOpen, () => {
    setCustomizing(false);
    return true;
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const persistLayout = async (next: DashboardWidgetConfig[]) => {
    setLayout(next);
    try {
      await updatePreferences({ dashboard_layout: next });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save dashboard layout", "error");
    }
  };

  const modeFlags = useModeFlags();
  const modeLayout = layout.filter((w) => widgetAllowed(w.id, modeFlags));
  const visibleWidgets = modeLayout.filter((w) => w.visible);
  const hiddenWidgets = modeLayout.filter((w) => !w.visible);
  const isVisible = (id: string) => visibleWidgets.some((w) => w.id === id);

  const { data: dayData } = useQuery({
    queryKey: ["nutrition", "day", today],
    queryFn: () =>
      apiGet<{ days: DayNutrition[] }>(`/api/v1/nutrition/logs?from=${today}&to=${today}`),
    enabled: isVisible("calories_macros") || isVisible("hydration"),
  });

  const { data: routinesData } = useQuery({
    queryKey: ["routines", false],
    queryFn: () => apiGet<{ routines: Routine[] }>("/api/v1/routines"),
    enabled: isVisible("start_training"),
  });

  const { data: workoutsData } = useQuery({
    queryKey: ["workouts", "recent"],
    queryFn: () => apiGet<{ workouts: Workout[] }>("/api/v1/workouts?limit=5"),
    enabled: isVisible("recent_workouts"),
  });

  const { data: analyticsData } = useQuery({
    queryKey: ["analytics", "workouts", 7],
    queryFn: () => apiGet<DashboardAnalytics>("/api/v1/workouts/analytics/summary?days=7"),
    enabled: isVisible("quick_stats") || isVisible("weekly_muscle") || isVisible("recent_prs"),
  });

  const { data: metricsData } = useQuery({
    queryKey: ["body-metrics"],
    queryFn: () => apiGet<{ metrics: BodyMetric[] }>("/api/v1/metrics/body?limit=7"),
    enabled: isVisible("body_weight"),
  });

  const { data: hcData } = useQuery({
    queryKey: ["health-connect", 7],
    queryFn: () => apiGet<HealthConnectSummary>("/api/v1/health-connect/summary?days=7"),
    enabled: isVisible("health_connect"),
  });

  const { data: feedData } = useQuery({
    queryKey: ["social-feed", "dashboard"],
    queryFn: () => apiGet<{ posts: SocialPost[] }>("/api/v1/social/feed?scope=friends&limit=2"),
    enabled: isVisible("friends_feed"),
  });

  const waterMutation = useMutation({
    mutationFn: (amountMl: number) =>
      apiPost<{ log?: { id?: string } }>("/api/v1/nutrition/water", {
        logged_date: today,
        amount_ml: amountMl,
      }),
    onSuccess: (res, amountMl) => {
      void maybeAutoWriteHydration(amountMl, res?.log?.id);
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(
        `+${waterUnit === "oz" ? `${mlToOz(amountMl)} oz` : `${amountMl} ml`} water`,
        "success"
      );
    },
  });

  const toggleDayTypeMutation = useMutation({
    mutationFn: (nextType: "training" | "rest") =>
      apiPut("/api/v1/nutrition/day-type", { date: today, day_type: nextType }),
    onSuccess: async (_, nextType) => {
      await queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(
        `Switched to ${nextType === "training" ? "Training" : "Rest"} Day targets`,
        "success"
      );
    },
    onError: (err: Error) => {
      toast(err.message || "Failed to switch day targets", "error");
    },
  });

  const day = dayData?.days?.[0];
  const routines = routinesData?.routines ?? [];
  const recentWorkouts = workoutsData?.workouts ?? [];
  const metricPoints = (metricsData?.metrics ?? [])
    .filter((m) => m.weight_kg !== null)
    .slice(0, 7)
    .reverse();
  const latestWeight = metricsData?.metrics?.[0]?.weight_kg ?? null;
  const prevWeight = metricsData?.metrics?.[1]?.weight_kg ?? null;
  const weightDelta =
    latestWeight !== null && prevWeight !== null ? latestWeight - prevWeight : null;

  const waterConsumed = day?.totals.water_ml ?? 0;
  const waterTarget = day?.target.water_ml ?? 3000;
  const waterPct = Math.min(100, (waterConsumed / Math.max(1, waterTarget)) * 100);

  const openAi = () => {
    if (onOpenAiMeal) onOpenAiMeal();
    else setAiOpenLocal(true);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldVisIdx = visibleWidgets.findIndex((w) => w.id === active.id);
    const newVisIdx = visibleWidgets.findIndex((w) => w.id === over.id);
    if (oldVisIdx < 0 || newVisIdx < 0) return;
    const reorderedVisible = arrayMove(visibleWidgets, oldVisIdx, newVisIdx);
    void persistLayout([...reorderedVisible, ...hiddenWidgets]);
  };

  const moveVisible = (visIdx: number, delta: -1 | 1) => {
    const targetIdx = visIdx + delta;
    if (targetIdx < 0 || targetIdx >= visibleWidgets.length) return;
    const nextVisible = arrayMove(visibleWidgets, visIdx, targetIdx);
    void persistLayout([...nextVisible, ...hiddenWidgets]);
  };

  const toggleWidth = (id: string) => {
    const next = layout.map((w) =>
      w.id === id ? { ...w, size: w.size === "full" ? ("half" as const) : ("full" as const) } : w
    );
    void persistLayout(next);
  };

  const setWidgetVisible = (id: string, visible: boolean) => {
    const next = layout.map((w) => (w.id === id ? { ...w, visible } : w));
    void persistLayout(next);
  };

  const renderWidgetBody = (id: string) => {
    switch (id) {
      case "routine_rotation":
        return <RotationCard className="h-full" />;

      case "calories_macros":
        return (
          <Card
            role="button"
            tabIndex={0}
            onClick={() => onNavigate("nutrition")}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onNavigate("nutrition");
              }
            }}
            aria-label="Open nutrition"
            className="press p-4 sm:p-5 space-y-3 font-nutrition cursor-pointer"
          >
            {day && day.target_mode !== "same" && (
              <button
                type="button"
                disabled={toggleDayTypeMutation.isPending}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleDayTypeMutation.mutate(day.day_type === "training" ? "rest" : "training");
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer transition-colors disabled:opacity-60",
                  day.day_type === "training" ? "text-accent-soft" : "text-[#a39a91] hover:text-white"
                )}
                title="Tap to switch between Training and Rest day targets"
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    day.day_type === "training" ? "bg-accent" : "bg-[#8a8178]"
                  )}
                />
                {toggleDayTypeMutation.isPending
                  ? "Switching..."
                  : day.day_type === "training"
                  ? "Training day"
                  : "Rest day"}
              </button>
            )}
            {day ? (
              <MacroRings totals={day.totals} target={day.target} burnedKcal={day.burned_calories_kcal} />
            ) : (
              <div className="flex h-36 items-center gap-4" aria-label="Loading today's targets">
                <Skeleton className="h-28 w-28 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2.5">
                  <Skeleton className="h-3 w-3/4" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-2/3" />
                </div>
              </div>
            )}
          </Card>
        );

      case "quick_stats":
        return (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-[#a39a91]">
                <Flame className="w-3.5 h-3.5 text-[#F59E0B]" /> Streak
              </div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
                {analyticsData?.current_streak_days ?? 0}d
              </div>
              <div className="text-xs text-[#8a8178] mt-0.5">
                {analyticsData?.total_workouts ?? 0} workouts (7d)
              </div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-[#a39a91]">
                <Activity className="w-3.5 h-3.5 text-accent" /> 7d Volume
              </div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
                {Math.round(formatWeight(analyticsData?.total_volume_kg ?? 0, weightUnit)).toLocaleString()}
              </div>
              <div className="text-xs text-[#8a8178] mt-0.5">{weightUnit} lifted</div>
            </Card>
            <Card className="p-4 col-span-2">
              <div className="flex items-center justify-between text-xs font-medium text-[#a39a91]">
                <span>7-Day Activity</span>
                <button
                  type="button"
                  onClick={() => onNavigate("analytics")}
                  className="text-accent-soft hover:text-white cursor-pointer"
                >
                  Analytics →
                </button>
              </div>
              <div className="flex items-center gap-1.5 mt-2.5">
                {(analyticsData?.calendar_activity ?? []).map((d) => (
                  <div
                    key={d.date}
                    title={`${d.date}: ${d.workout_count} workout(s)`}
                    className={cn(
                      "flex-1 h-8 rounded-md border flex items-center justify-center text-xs font-mono",
                      d.workout_count > 0
                        ? "bg-[#10B981]/25 border-[#10B981]/40 text-[#34D399]"
                        : "bg-[#0d0c0a] border-white/[0.06] text-[#4B5563]"
                    )}
                  >
                    {d.date.slice(8)}
                  </div>
                ))}
              </div>
            </Card>
          </div>
        );

      case "start_training":
        return (
          <Card className="p-5 space-y-3 h-full">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Start Training</h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("workout")}>
                All →
              </Button>
            </div>
            {routines.length === 0 ? (
              <div className="rounded-xl bg-[#0d0c0a] border border-dashed border-white/10 p-5 text-center space-y-2">
                <Dumbbell className="w-6 h-6 text-[#8a8178] mx-auto" />
                <div className="text-xs text-[#a39a91]">
                  Create your first routine or start an empty workout.
                </div>
                <Button
                  size="sm"
                  onClick={async () => {
                    await startWorkout({ title: "Quick Workout" });
                  }}
                >
                  <Plus className="w-3.5 h-3.5" /> Quick Workout
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                {routines.slice(0, 3).map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0c0a] border border-white/[0.06] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{r.name}</div>
                      <div className="text-xs text-[#8a8178]">
                        {r.exercises.length} exercises ·{" "}
                        {r.exercises.reduce((s, e) => s + e.sets.length, 0)} sets
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={async () => {
                        await startWorkout({ routineId: r.id });
                      }}
                    >
                      <Play className="w-3.5 h-3.5 fill-white" /> Start
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );

      case "health_connect": {
        const hcToday = hcData?.today;
        const sleepHrs = hcToday?.sleep_minutes
          ? `${Math.floor(hcToday.sleep_minutes / 60)}h ${hcToday.sleep_minutes % 60}m`
          : "—";
        return (
          <Card className="p-5 space-y-3 h-full">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-[#10B981]" />
                <h2 className="text-base font-semibold text-white">Health Connect</h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("settings")}>
                Sync →
              </Button>
            </div>
            {hcToday ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#a39a91]">
                    <Footprints className="w-3.5 h-3.5 text-accent" /> Steps
                  </div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums mt-1">
                    {hcToday.steps.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#a39a91]">
                    <Flame className="w-3.5 h-3.5 text-[#F59E0B]" /> Active kcal
                  </div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums mt-1">
                    {hcToday.active_calories_kcal.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#a39a91]">
                    <Moon className="w-3.5 h-3.5 text-[#8B5CF6]" /> Sleep
                  </div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums mt-1">
                    {sleepHrs}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-[#a39a91]">
                    <HeartPulse className="w-3.5 h-3.5 text-[#F43F5E]" /> Resting HR
                  </div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums mt-1">
                    {hcToday.resting_heart_rate_bpm ? `${hcToday.resting_heart_rate_bpm} bpm` : "—"}
                  </div>
                  {hcToday.avg_heart_rate_bpm ? (
                    <div className="text-[11px] text-[#8a8178] mt-0.5">
                      avg {hcToday.avg_heart_rate_bpm}
                      {hcToday.max_heart_rate_bpm ? ` · max ${hcToday.max_heart_rate_bpm}` : ""}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-[#0d0c0a] border border-dashed border-white/10 p-5 text-center space-y-2">
                <HeartPulse className="w-6 h-6 text-[#8a8178] mx-auto" />
                <div className="text-xs text-[#a39a91]">
                  Connect Android Health Connect in Settings to sync steps, sleep, active calories & resting HR.
                </div>
                <Button size="sm" variant="secondary" onClick={() => onNavigate("settings")}>
                  Configure Sync
                </Button>
              </div>
            )}
          </Card>
        );
      }

      case "hydration":
        return (
          <Card className="p-5 space-y-3 h-full font-nutrition">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Droplets className="w-4 h-4 text-[#06B6D4]" />
                <h2 className="text-base font-semibold text-white">Hydration</h2>
              </div>
              <span className="font-mono text-xs text-[#a39a91] tabular-nums">
                {Math.round(waterPct)}%
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-2xl font-bold text-white tabular-nums">
                {waterUnit === "oz"
                  ? `${mlToOz(waterConsumed)} oz`
                  : `${(waterConsumed / 1000).toFixed(2)} L`}
              </span>
              <span className="text-xs text-[#8a8178]">
                / {waterUnit === "oz" ? `${mlToOz(waterTarget)} oz` : `${(waterTarget / 1000).toFixed(1)} L`}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#06B6D4] to-accent transition-all duration-300"
                style={{ width: `${waterPct}%` }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button
                size="sm"
                variant="secondary"
                disabled={waterMutation.isPending}
                onClick={() => waterMutation.mutate(250)}
              >
                <Plus className="w-3.5 h-3.5 text-[#22D3EE]" />
                {waterUnit === "oz" ? `${mlToOz(250)} oz` : "250 ml"}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={waterMutation.isPending}
                onClick={() => waterMutation.mutate(500)}
              >
                <Plus className="w-3.5 h-3.5 text-[#22D3EE]" />
                {waterUnit === "oz" ? `${mlToOz(500)} oz` : "500 ml"}
              </Button>
            </div>
          </Card>
        );

      case "recent_workouts":
        return (
          <Card className="p-5 space-y-3 h-full">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Recent Workouts</h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("workout")}>
                History →
              </Button>
            </div>
            {recentWorkouts.length === 0 ? (
              <div className="text-xs text-[#8a8178] py-6 text-center">
                No completed workouts yet.
              </div>
            ) : (
              <div className="space-y-2">
                {recentWorkouts.slice(0, 4).map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#0d0c0a] border border-white/[0.06] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{w.title}</div>
                      <div className="text-xs text-[#8a8178] font-mono tabular-nums">
                        {formatDuration(w.duration_seconds)} ·{" "}
                        {Math.round(formatWeight(w.total_volume_kg, weightUnit))} {weightUnit}
                      </div>
                    </div>
                    {w.personal_records.length > 0 && (
                      <Badge tone="emerald">
                        <Award className="w-3 h-3" /> {w.personal_records.length}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        );

      case "body_weight":
        return (
          <Card className="p-5 space-y-3 h-full">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#10B981]" />
                <h2 className="text-base font-semibold text-white">Body Weight</h2>
              </div>
              <div className="flex items-center">
                <Button size="sm" variant="ghost" onClick={() => setPhotosOpen(true)}>
                  Photos
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => (onOpenQuickWeight ? onOpenQuickWeight() : onNavigate("nutrition"))}
                >
                  Log →
                </Button>
              </div>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-bold text-white tabular-nums">
                {latestWeight !== null ? `${formatWeight(latestWeight, weightUnit)} ${weightUnit}` : "—"}
              </span>
              {weightDelta !== null && (
                <Badge tone={weightDelta <= 0 ? "emerald" : "amber"}>
                  {weightDelta >= 0 ? "+" : ""}
                  {formatWeight(weightDelta, weightUnit)} {weightUnit}
                </Badge>
              )}
            </div>
            {metricPoints.length >= 2 && (
              <div className="h-24 pt-1">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={metricPoints.map((m) => ({
                      date: m.recorded_date.slice(5),
                      w: formatWeight(m.weight_kg ?? 0, weightUnit),
                    }))}
                  >
                    <XAxis dataKey="date" hide />
                    <YAxis domain={["auto", "auto"]} hide />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#151311",
                        border: "1px solid rgba(255,255,255,0.12)",
                        borderRadius: "8px",
                        fontSize: "11px",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="w"
                      stroke="#10B981"
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
        );

      case "weekly_muscle": {
        const muscles = (analyticsData?.muscle_distribution ?? []).slice(0, 6);
        const maxSets = Math.max(1, ...muscles.map((m) => m.total_sets));
        return (
          <Card className="p-5 space-y-3 h-full">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Weekly Muscle Volume</h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("analytics")}>
                Full →
              </Button>
            </div>
            {muscles.length === 0 ? (
              <div className="text-xs text-[#8a8178] py-6 text-center">
                Log workouts to break down weekly sets by muscle group.
              </div>
            ) : (
              <div className="space-y-2">
                {muscles.map((m) => (
                  <div key={m.muscle_group} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#d8d0c8]">
                        {MUSCLE_GROUP_LABELS[m.muscle_group as MuscleGroup] ?? m.muscle_group}
                      </span>
                      <span className="font-mono text-[#a39a91] tabular-nums">{m.total_sets} sets</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${(m.total_sets / maxSets) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      }

      case "recent_prs": {
        const prs = (analyticsData?.recent_prs ?? []).slice(0, 5);
        return (
          <Card className="p-5 space-y-3 h-full">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-[#10B981]" />
                <h2 className="text-base font-semibold text-white">Recent PRs</h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("analytics")}>
                All →
              </Button>
            </div>
            {prs.length === 0 ? (
              <div className="text-xs text-[#8a8178] py-6 text-center">
                No personal records logged in the past 7 days yet.
              </div>
            ) : (
              <div className="space-y-2">
                {prs.map((pr) => (
                  <div
                    key={pr.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#0d0c0a] border border-white/[0.06] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {pr.exercise_name}
                      </div>
                      <div className="text-xs text-[#8a8178] capitalize">
                        {pr.record_type.replace(/_/g, " ")}
                      </div>
                    </div>
                    <Badge tone="emerald">
                      {formatWeight(pr.value, weightUnit)} {weightUnit}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      }

      case "friends_feed": {
        const posts = feedData?.posts ?? [];
        return (
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-accent" />
                <h2 className="text-base font-semibold text-white">Friends Activity</h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("social")}>
                Open Feed →
              </Button>
            </div>
            {posts.length === 0 ? (
              <div className="text-xs text-[#8a8178] py-4 text-center">
                Add friends or share a workout in Social to see activity here.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {posts.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl bg-[#0d0c0a] border border-white/[0.06] p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <UserAvatar
                        name={p.author.display_name}
                        avatarUrl={p.author.avatar_url}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {p.author.display_name}
                        </div>
                        <div className="text-xs text-[#8a8178] truncate">{p.title}</div>
                      </div>
                    </div>
                    {p.workout && (
                      <div className="flex items-center gap-2 text-xs font-mono text-[#a39a91]">
                        <span>{formatDuration(p.workout.duration_seconds)}</span>
                        <span>·</span>
                        <span>
                          {Math.round(formatWeight(p.workout.total_volume_kg, weightUnit))}{" "}
                          {weightUnit}
                        </span>
                        {p.workout.pr_count > 0 && (
                          <Badge tone="emerald">{p.workout.pr_count} PR</Badge>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        );
      }

      default:
        return null;
    }
  };

  const shortDate = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return (
    <div className="space-y-4">
      {/* Ultra-compact top strip so widgets sit high on mobile */}
      {customizing && (
        <div className="space-y-2 rounded-2xl border border-white/[0.08] bg-[#151311] p-3">
          <p className="text-xs font-semibold text-[#a39a91]">Start from a layout</p>
          <div className="grid grid-cols-3 gap-2">
            {DASHBOARD_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                title={p.blurb}
                onClick={() => void persistLayout(layoutFromPreset(p))}
                className="rounded-xl bg-white/[0.05] px-2 py-2 text-xs font-semibold text-white hover:bg-white/10 cursor-pointer"
              >
                {p.title}
              </button>
            ))}
          </div>
        </div>
      )}
      {customizing ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#151311] border border-accent/40 px-3.5 py-2.5">
          <span className="text-xs font-semibold text-accent-soft truncate">
            Editing Dashboard
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button size="sm" variant="secondary" onClick={() => setAddModalOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> Add
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void persistLayout(DEFAULT_DASHBOARD_LAYOUT.map((w) => ({ ...w })))}
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </Button>
            <Button size="sm" onClick={() => setCustomizing(false)}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 min-h-6">
          <p className="text-xs font-medium text-[#a39a91] truncate">
            {shortDate} · {user?.display_name.split(" ")[0] ?? "Athlete"}
          </p>
          <button
            type="button"
            onClick={() => setCustomizing(true)}
            className="hidden lg:inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-[#a39a91] hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Customize
          </button>
        </div>
      )}

      {!customizing && modeFlags.workouts && <WatchWorkoutPrompt />}

      {/* Modular Widget Grid */}
      {visibleWidgets.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-white">All dashboard widgets are hidden</div>
          <p className="text-xs text-[#a39a91]">
            Add widgets back or reset to the default layout.
          </p>
          <div className="flex justify-center gap-2">
            <Button size="sm" onClick={() => setAddModalOpen(true)}>
              <Plus className="w-3.5 h-3.5" /> Add Widget
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void persistLayout(DEFAULT_DASHBOARD_LAYOUT.map((w) => ({ ...w })))}
            >
              Reset Default
            </Button>
          </div>
        </Card>
      ) : (
        <>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={visibleWidgets.map((w) => w.id)} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch">
                {visibleWidgets.map((cfg, idx) => (
                  <SortableWidgetShell
                    key={cfg.id}
                    config={cfg}
                    index={idx}
                    totalVisible={visibleWidgets.length}
                    customizing={customizing}
                    onMoveUp={() => moveVisible(idx, -1)}
                    onMoveDown={() => moveVisible(idx, 1)}
                    onToggleSize={() => toggleWidth(cfg.id)}
                    onRemove={() => setWidgetVisible(cfg.id, false)}
                  >
                    {renderWidgetBody(cfg.id)}
                  </SortableWidgetShell>
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {!customizing && (
            <div className="flex justify-center pt-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCustomizing(true)}
                className="text-[#a39a91] hover:text-white"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Customize Dashboard
              </Button>
            </div>
          )}
        </>
      )}

      <ProgressPhotosModal open={photosOpen} onOpenChange={setPhotosOpen} />

      {/* Add Widget Modal */}
      <Modal
        open={addModalOpen}
        onOpenChange={setAddModalOpen}
        title="Add Dashboard Widget"
        description="Toggle any hidden widget back onto your home dashboard."
        maxWidth="max-w-md"
      >
        <div className="space-y-2">
          {hiddenWidgets.length === 0 ? (
            <div className="text-center py-6 text-xs text-[#a39a91]">
              All {DASHBOARD_WIDGETS.length} widgets are currently on your dashboard.
            </div>
          ) : (
            hiddenWidgets.map((w) => {
              const meta = WIDGET_META_MAP[w.id];
              return (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0c0a] border border-white/[0.08] p-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white">{meta?.title ?? w.id}</div>
                    <div className="text-xs text-[#a39a91] mt-0.5">{meta?.description}</div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      setWidgetVisible(w.id, true);
                    }}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add
                  </Button>
                </div>
              );
            })
          )}
        </div>
      </Modal>

      {!onOpenAiMeal && (
        <AiMealParserModal
          open={aiOpenLocal}
          onOpenChange={setAiOpenLocal}
          mealSlot={defaultMealSlot()}
          loggedDate={today}
          onOpenSettings={() => onNavigate("settings")}
        />
      )}
    </div>
  );
}
