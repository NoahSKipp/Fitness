import { defaultMealSlot } from "../lib/meal-slot";
import { useEffect, useState } from "react";
import { ProgressPhotosModal } from "../components/nutrition/ProgressPhotosModal";
import { useModeFlags, widgetAllowed } from "../lib/app-mode";
import { YearReviewPrompt } from "../components/year/YearReview";
import { WatchWorkoutPrompt } from "../components/dashboard/WatchWorkoutPrompt";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { arrayMove, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Activity,
  ArrowDown,
  Check,
  ArrowUp,
  Trophy,
  Columns2,
  ChevronRight,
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
  type MuscleGroup,
} from "@anvil/shared";
import { apiGet, apiPost, apiPut } from "../lib/api";
import { HOLD_CLASS, HoldToSort, LIFTED_CLASS, holdListeners } from "../components/layout/HoldToSort";
import { useBackHandler } from "../lib/back-navigation";
import { maybeAutoWriteHydration } from "../lib/health-connect";
import { breakLabel, useMyBreak } from "../lib/breaks";
import { HEALTH_APP } from "../lib/platform";
import type {
  BodyMetric,
  DashboardWidgetConfig,
  DayNutrition,
  HealthConnectSummary,
  Routine,
  SocialPost,
  Workout,
} from "../lib/types";
import { useToday } from "../lib/local-day";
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
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: config.id });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-widget={config.id}
      {...(customizing ? {} : holdListeners(listeners))}
      className={cn(
        isFull ? "lg:col-span-2" : "lg:col-span-1",
        !customizing && HOLD_CLASS,
        isDragging && LIFTED_CLASS
      )}
    >
      {customizing ? (
        <div className="rounded-2xl border border-ink/40 bg-well/90 overflow-hidden shadow-lg shadow-black/40">
          <div className="flex items-center justify-between gap-2 px-3 py-2 bg-ink/10 border-b border-ink/40">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                aria-label={`Drag ${meta?.title ?? config.id}`}
                className="p-1 text-ink-soft hover:text-ink cursor-grab active:cursor-grabbing touch-none shrink-0"
                {...attributes}
                onPointerDown={listeners?.onPointerDown as React.PointerEventHandler | undefined}
                onKeyDown={listeners?.onKeyDown as React.KeyboardEventHandler | undefined}
              >
                <GripVertical className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold text-ink truncate">
                {meta?.title ?? config.id}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onMoveUp}
                disabled={index === 0}
                aria-label="Move widget up"
                className="p-1 rounded text-ink-muted hover:text-ink hover:bg-ink/10 disabled:opacity-30 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onMoveDown}
                disabled={index >= totalVisible - 1}
                aria-label="Move widget down"
                className="p-1 rounded text-ink-muted hover:text-ink hover:bg-ink/10 disabled:opacity-30 cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onToggleSize}
                title={isFull ? "Switch to half width" : "Switch to full width"}
                aria-label="Toggle widget width"
                className="hidden lg:inline-flex p-1 rounded text-ink-soft hover:text-ink hover:bg-ink/10 cursor-pointer"
              >
                {isFull ? <Columns2 className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={onRemove}
                aria-label={`Remove ${meta?.title ?? config.id}`}
                className="p-1 rounded text-danger hover:text-ink hover:bg-danger/20 cursor-pointer"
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
  onOpenBreak,
  onOpenAiMeal,
  onOpenQuickWeight,
  customizing: customizingProp,
  onCustomizingChange,
}: {
  onNavigate: (tab: NavTab) => void;
  onOpenBreak: () => void;
  onOpenAiMeal?: () => void;
  onOpenQuickWeight?: () => void;
  customizing?: boolean;
  onCustomizingChange?: (v: boolean) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const weightUnit = user?.weight_unit ?? "kg";
  const waterUnit = user?.water_unit ?? "ml";
  const today = useToday();
  const myBreak = useMyBreak().data?.break;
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

  // The layout choices sit at the top; the button that opens them can be at the very bottom
  useEffect(() => {
    if (customizing) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [customizing]);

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
  const presets = DASHBOARD_PRESETS.filter(
    (p) => (p.id !== "workout" || modeFlags.workouts) && (p.id !== "nutrition" || modeFlags.nutrition)
  );
  const visibleKey = visibleWidgets.map((w) => w.id).join();
  const activePreset = presets.find(
    (p) => p.show.map(([id]) => id as string).filter((id) => widgetAllowed(id, modeFlags)).join() === visibleKey
  )?.id;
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
    refetchOnMount: "always",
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

  // Widgets of a part of the app that is switched off are not on screen but keep their place in the list
  const saveOrder = (visible: DashboardWidgetConfig[]) =>
    void persistLayout([...visible, ...hiddenWidgets, ...layout.filter((w) => !widgetAllowed(w.id, modeFlags))]);

  const begin = async (opts: { routineId?: string; title?: string }) => {
    try {
      await startWorkout(opts);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start the workout", "error");
    }
  };

  const moveVisible = (visIdx: number, delta: -1 | 1) => {
    const targetIdx = visIdx + delta;
    if (targetIdx < 0 || targetIdx >= visibleWidgets.length) return;
    saveOrder(arrayMove(visibleWidgets, visIdx, targetIdx));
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
                  day.day_type === "training" ? "text-ink-soft" : "text-ink-muted hover:text-ink"
                )}
                title="Tap to switch between Training and Rest day targets"
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    day.day_type === "training" ? "bg-accent" : "bg-ink-faint"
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
              <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                <Flame className="w-3.5 h-3.5 text-warning" /> Streak
              </div>
              <div className="font-stat text-3xl font-semibold text-ink tabular-nums mt-1">
                {analyticsData?.current_streak_days ?? 0}d
              </div>
              <div className="text-xs text-ink-faint mt-0.5">
                {analyticsData?.total_workouts ?? 0} workouts (7d)
              </div>
            </Card>
            <Card className="p-4">
              <div className="flex items-center gap-2 text-xs font-medium text-ink-muted">
                <Activity className="w-3.5 h-3.5 text-ink" /> 7d Volume
              </div>
              <div className="font-stat text-3xl font-semibold text-ink tabular-nums mt-1">
                {Math.round(formatWeight(analyticsData?.total_volume_kg ?? 0, weightUnit)).toLocaleString()}
              </div>
              <div className="text-xs text-ink-faint mt-0.5">{weightUnit} lifted</div>
            </Card>
            <Card className="p-4 col-span-2">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>7-Day Activity</span>
                <button
                  type="button"
                  onClick={() => onNavigate("analytics")}
                  className="text-ink-soft hover:text-ink cursor-pointer"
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
                        ? "bg-success/25 border-success/40 text-success"
                        : "bg-well border-ink/[0.06] text-ink-faint"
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
              <h2 className="text-base font-semibold text-ink">Routines</h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("workout")}>
                All →
              </Button>
            </div>
            {routines.length === 0 ? (
              <div className="space-y-2">
                <p className="text-sm text-ink-faint">No routines yet. Create one in Workout, or just start training.</p>
                <Button size="sm" variant="secondary" onClick={() => void begin({ title: "Quick Workout" })}>
                  Start empty workout
                </Button>
              </div>
            ) : (
              <ul className="-mx-1 divide-y divide-ink/[0.06]">
                {routines.slice(0, 4).map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => void begin({ routineId: r.id })}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-ink/[0.04] cursor-pointer"
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-medium leading-snug text-ink">{r.name}</span>
                        <span className="block text-xs text-ink-faint">
                          {r.exercises.length} exercises · {r.exercises.reduce((s, e) => s + e.sets.length, 0)} sets
                        </span>
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" />
                    </button>
                  </li>
                ))}
              </ul>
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
                <HeartPulse className="w-4 h-4 text-success" />
                <h2 className="text-base font-semibold text-ink">{HEALTH_APP}</h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("settings")}>
                Sync →
              </Button>
            </div>
            {hcToday ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-ink/[0.04] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <Footprints className="w-3.5 h-3.5 text-ink" /> Steps
                  </div>
                  <div className="font-stat text-2xl font-semibold text-ink tabular-nums mt-1">
                    {hcToday.steps.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-ink/[0.04] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <Flame className="w-3.5 h-3.5 text-warning" /> Active kcal
                  </div>
                  <div className="font-stat text-2xl font-semibold text-ink tabular-nums mt-1">
                    {hcToday.active_calories_kcal.toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl bg-ink/[0.04] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <Moon className="w-3.5 h-3.5 text-ink-soft" /> Sleep
                  </div>
                  <div className="font-stat text-2xl font-semibold text-ink tabular-nums mt-1">
                    {sleepHrs}
                  </div>
                </div>
                <div className="rounded-xl bg-ink/[0.04] p-3">
                  <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                    <HeartPulse className="w-3.5 h-3.5 text-danger" /> Resting HR
                  </div>
                  <div className="font-stat text-2xl font-semibold text-ink tabular-nums mt-1">
                    {hcToday.resting_heart_rate_bpm ? `${hcToday.resting_heart_rate_bpm} bpm` : "—"}
                  </div>
                  {hcToday.avg_heart_rate_bpm ? (
                    <div className="text-xs text-ink-faint mt-0.5">
                      avg {hcToday.avg_heart_rate_bpm}
                      {hcToday.max_heart_rate_bpm ? ` · max ${hcToday.max_heart_rate_bpm}` : ""}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-ink-faint">Connect {HEALTH_APP} to see steps, sleep, active calories and resting heart rate here.</p>
                <Button size="sm" variant="secondary" onClick={() => onNavigate("settings")}>
                  Set up in Settings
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
                <Droplets className="w-4 h-4 text-water" />
                <h2 className="text-base font-semibold text-ink">Hydration</h2>
              </div>
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                {Math.round(waterPct)}%
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <span className="font-stat text-3xl font-semibold text-ink tabular-nums">
                {waterUnit === "oz"
                  ? `${mlToOz(waterConsumed)} oz`
                  : `${(waterConsumed / 1000).toFixed(2)} L`}
              </span>
              <span className="text-xs text-ink-faint">
                / {waterUnit === "oz" ? `${mlToOz(waterTarget)} oz` : `${(waterTarget / 1000).toFixed(1)} L`}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-ink/[0.07] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-water to-water transition-all duration-300"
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
                <Plus className="w-3.5 h-3.5 text-water" />
                {waterUnit === "oz" ? `${mlToOz(250)} oz` : "250 ml"}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={waterMutation.isPending}
                onClick={() => waterMutation.mutate(500)}
              >
                <Plus className="w-3.5 h-3.5 text-water" />
                {waterUnit === "oz" ? `${mlToOz(500)} oz` : "500 ml"}
              </Button>
            </div>
          </Card>
        );

      case "recent_workouts":
        return (
          <Card className="p-5 space-y-3 h-full">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">Recent Workouts</h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("workout")}>
                History →
              </Button>
            </div>
            {recentWorkouts.length === 0 ? (
              <div className="text-xs text-ink-faint py-6 text-center">
                No completed workouts yet.
              </div>
            ) : (
              <div className="space-y-2">
                {recentWorkouts.slice(0, 4).map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-well border border-ink/[0.06] px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink truncate">{w.title}</div>
                      <div className="text-xs text-ink-faint font-mono tabular-nums">
                        {formatDuration(w.duration_seconds)} ·{" "}
                        {Math.round(formatWeight(w.total_volume_kg, weightUnit))} {weightUnit}
                      </div>
                    </div>
                    {w.personal_records.length > 0 && (
                      <Badge tone="amber">
                        <Trophy className="w-3 h-3" /> {w.personal_records.length}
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
                <Scale className="w-4 h-4 text-success" />
                <h2 className="text-base font-semibold text-ink">Body Weight</h2>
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
              <span className="font-stat text-3xl font-semibold text-ink tabular-nums">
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
                        backgroundColor: "var(--color-surface)",
                        border: "1px solid rgba(255,255,255,0.12)",
                        borderRadius: "8px",
                        fontSize: "11px",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="w"
                      stroke="var(--color-success)"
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
              <h2 className="text-base font-semibold text-ink">Weekly Muscle Volume</h2>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("analytics")}>
                Full →
              </Button>
            </div>
            {muscles.length === 0 ? (
              <div className="text-xs text-ink-faint py-6 text-center">
                Log workouts to break down weekly sets by muscle group.
              </div>
            ) : (
              <div className="space-y-2">
                {muscles.map((m) => (
                  <div key={m.muscle_group} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-ink-soft">
                        {MUSCLE_GROUP_LABELS[m.muscle_group as MuscleGroup] ?? m.muscle_group}
                      </span>
                      <span className="font-mono text-ink-muted tabular-nums">{m.total_sets} sets</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-ink/[0.06] overflow-hidden">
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
                <Trophy className="w-4 h-4 text-warning" />
                <h2 className="text-base font-semibold text-ink">Recent PRs</h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("analytics")}>
                All →
              </Button>
            </div>
            {prs.length === 0 ? (
              <div className="text-xs text-ink-faint py-6 text-center">
                No personal records logged in the past 7 days yet.
              </div>
            ) : (
              <div className="space-y-2">
                {prs.map((pr) => (
                  <div
                    key={pr.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-well border border-ink/[0.06] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink truncate">
                        {pr.exercise_name}
                      </div>
                      <div className="text-xs text-ink-faint capitalize">
                        {pr.record_type.replace(/_/g, " ")}
                      </div>
                    </div>
                    <Badge tone="amber">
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
                <Users className="w-4 h-4 text-ink" />
                <h2 className="text-base font-semibold text-ink">Friends Activity</h2>
              </div>
              <Button size="sm" variant="ghost" onClick={() => onNavigate("social")}>
                Open Feed →
              </Button>
            </div>
            {posts.length === 0 ? (
              <div className="text-xs text-ink-faint py-4 text-center">
                Add friends or share a workout in Social to see activity here.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {posts.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl bg-well border border-ink/[0.06] p-3 space-y-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <UserAvatar
                        name={p.author.display_name}
                        avatarUrl={p.author.avatar_url}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-ink truncate">
                          {p.author.display_name}
                        </div>
                        <div className="text-xs text-ink-faint truncate">{p.title}</div>
                      </div>
                    </div>
                    {p.workout && (
                      <div className="flex items-center gap-2 text-xs font-mono text-ink-muted">
                        <span>{formatDuration(p.workout.duration_seconds)}</span>
                        <span>·</span>
                        <span>
                          {Math.round(formatWeight(p.workout.total_volume_kg, weightUnit))}{" "}
                          {weightUnit}
                        </span>
                        {p.workout.pr_count > 0 && (
                          <Badge tone="amber">{p.workout.pr_count} PR</Badge>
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
        <div className="space-y-2 rounded-2xl bg-surface p-3">
          <p className="text-xs font-semibold text-ink-muted">Layout</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {presets.map((p) => {
              const active = p.id === activePreset;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    const before = layout;
                    void persistLayout(layoutFromPreset(p));
                    if (!activePreset) {
                      toast(`${p.title} layout applied`, "success", {
                        label: "Undo",
                        onClick: () => void persistLayout(before),
                      });
                    }
                  }}
                  className={cn(
                    "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left cursor-pointer transition-colors",
                    active ? "border-ink/50 bg-ink/10" : "border-ink/[0.08] bg-ink/[0.04] hover:bg-ink/[0.08]"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">{p.title}</span>
                    <span className="block text-xs text-ink-muted">{p.blurb}</span>
                  </span>
                  {active && <Check className="h-4 w-4 shrink-0 text-success" />}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-ink-faint">
            {activePreset ? "Add, move or remove cards below to make it yours." : "You have your own layout. Picking one replaces it."}
          </p>
        </div>
      )}
      {customizing ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface border border-ink/40 px-3.5 py-2.5">
          <span className="text-xs font-semibold text-ink-soft truncate">
            Editing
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
          <p className="text-xs font-medium text-ink-muted truncate">
            {shortDate} · {user?.display_name.split(" ")[0] ?? "Athlete"}
            {myBreak && (
              <button type="button" onClick={onOpenBreak} className="ml-1 font-semibold text-ink-soft cursor-pointer hover:text-ink">
                · {breakLabel(myBreak)}
              </button>
            )}
          </p>
          <button
            type="button"
            onClick={() => setCustomizing(true)}
            className="hidden lg:inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-ink-muted hover:text-ink hover:bg-ink/[0.06] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Customize
          </button>
        </div>
      )}

      {!customizing && modeFlags.workouts && <WatchWorkoutPrompt />}
      {!customizing && modeFlags.workouts && <YearReviewPrompt />}

      {/* Modular Widget Grid */}
      {visibleWidgets.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <div className="text-sm font-semibold text-ink">All dashboard widgets are hidden</div>
          <p className="text-xs text-ink-muted">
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
          <HoldToSort
            ids={visibleWidgets.map((w) => w.id)}
            onMove={(from, to) => saveOrder(arrayMove(visibleWidgets, from, to))}
            twoColumnsFrom={1024}
            className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch"
          >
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
          </HoldToSort>

          {!customizing && (
            <div className="flex flex-col items-center gap-1 pt-1">
              <p className="text-xs text-ink-faint">Hold a card to move it</p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCustomizing(true)}
                className="text-ink-muted hover:text-ink"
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
            <div className="text-center py-6 text-xs text-ink-muted">
              All {DASHBOARD_WIDGETS.length} widgets are currently on your dashboard.
            </div>
          ) : (
            hiddenWidgets.map((w) => {
              const meta = WIDGET_META_MAP[w.id];
              return (
                <div
                  key={w.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-well border border-ink/[0.08] p-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-ink">{meta?.title ?? w.id}</div>
                    <div className="text-xs text-ink-muted mt-0.5">{meta?.description}</div>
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
