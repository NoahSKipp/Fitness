import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  Droplets,
  Dumbbell,
  Flame,
  Play,
  Plus,
  Scale,
  Sparkles,
} from "lucide-react";
import { formatDuration, formatWeight, mlToOz, todayIsoDate } from "@ironspark/shared";
import { apiGet, apiPost } from "../lib/api";
import type { BodyMetric, DayNutrition, Routine, Workout } from "../lib/types";
import { useAuthStore } from "../stores/auth-store";
import { useActiveWorkoutStore } from "../stores/active-workout-store";
import { Badge, Button, Card, cn, useToast } from "../components/ui/primitives";
import { MacroRings } from "../components/nutrition/MacroRings";
import { AiMealParserModal } from "../components/nutrition/AiMealParserModal";
import type { NavTab } from "../components/layout/AppShell";

export function DashboardPage({
  onNavigate,
}: {
  onNavigate: (tab: NavTab) => void;
}) {
  const user = useAuthStore((s) => s.user);
  const weightUnit = user?.weight_unit ?? "kg";
  const waterUnit = user?.water_unit ?? "ml";
  const today = todayIsoDate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { startWorkout, workout: activeWorkout, openSheet } = useActiveWorkoutStore();
  const [aiOpen, setAiOpen] = useState(false);

  const { data: dayData } = useQuery({
    queryKey: ["nutrition", "day", today],
    queryFn: () =>
      apiGet<{ days: DayNutrition[] }>(`/api/v1/nutrition/logs?from=${today}&to=${today}`),
  });

  const { data: routinesData } = useQuery({
    queryKey: ["routines", false],
    queryFn: () => apiGet<{ routines: Routine[] }>("/api/v1/routines"),
  });

  const { data: workoutsData } = useQuery({
    queryKey: ["workouts", "recent"],
    queryFn: () => apiGet<{ workouts: Workout[] }>("/api/v1/workouts?limit=3"),
  });

  const { data: analyticsData } = useQuery({
    queryKey: ["analytics", "workouts", 7],
    queryFn: () =>
      apiGet<{
        current_streak_days: number;
        total_workouts: number;
        calendar_activity: Array<{ date: string; workout_count: number }>;
      }>("/api/v1/workouts/analytics/summary?days=7"),
  });

  const { data: metricsData } = useQuery({
    queryKey: ["body-metrics"],
    queryFn: () => apiGet<{ metrics: BodyMetric[] }>("/api/v1/metrics/body?limit=2"),
  });

  const waterMutation = useMutation({
    mutationFn: () =>
      apiPost("/api/v1/nutrition/water", { logged_date: today, amount_ml: 250 }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(`+${waterUnit === "oz" ? mlToOz(250) + " oz" : "250 ml"} water`, "success");
    },
  });

  const day = dayData?.days?.[0];
  const routines = routinesData?.routines ?? [];
  const recentWorkouts = workoutsData?.workouts ?? [];
  const latestWeight = metricsData?.metrics?.[0]?.weight_kg ?? null;
  const prevWeight = metricsData?.metrics?.[1]?.weight_kg ?? null;
  const weightDelta =
    latestWeight !== null && prevWeight !== null ? latestWeight - prevWeight : null;

  return (
    <div className="space-y-5">
      {/* Greeting Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Welcome back, {user?.display_name.split(" ")[0] ?? "Athlete"}
          </h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">{new Date().toDateString()}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => waterMutation.mutate()}>
            <Droplets className="w-3.5 h-3.5 text-[#22D3EE]" />+
            {waterUnit === "oz" ? `${mlToOz(250)}oz` : "250ml"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setAiOpen(true)}>
            <Sparkles className="w-3.5 h-3.5 text-[#60A5FA]" /> AI Meal Log
          </Button>
          {activeWorkout ? (
            <Button size="sm" onClick={openSheet}>
              <Play className="w-3.5 h-3.5 fill-white" /> Resume
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={async () => {
                await startWorkout({ title: "Quick Workout" });
              }}
            >
              <Plus className="w-3.5 h-3.5" /> Workout
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-[11px] font-medium text-[#9CA3AF]">
            <Flame className="w-3.5 h-3.5 text-[#F59E0B]" /> Streak
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {analyticsData?.current_streak_days ?? 0}d
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">
            {analyticsData?.total_workouts ?? 0} workouts (7d)
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2 text-[11px] font-medium text-[#9CA3AF]">
            <Droplets className="w-3.5 h-3.5 text-[#06B6D4]" /> Hydration
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {waterUnit === "oz"
              ? `${mlToOz(day?.totals.water_ml ?? 0)}oz`
              : `${((day?.totals.water_ml ?? 0) / 1000).toFixed(1)}L`}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">
            Target:{" "}
            {waterUnit === "oz"
              ? `${mlToOz(day?.target.water_ml ?? 3000)}oz`
              : `${((day?.target.water_ml ?? 3000) / 1000).toFixed(1)}L`}
          </div>
        </Card>

        <button
          type="button"
          onClick={() => onNavigate("nutrition")}
          className="text-left rounded-xl bg-[#121721] border border-white/[0.08] shadow-sm p-4 hover:border-[#10B981]/40 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#9CA3AF]">
            <span className="flex items-center gap-2">
              <Scale className="w-3.5 h-3.5 text-[#10B981]" /> Body Weight
            </span>
            <span className="text-[10px] text-[#60A5FA]">Log →</span>
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {latestWeight !== null ? `${formatWeight(latestWeight, weightUnit)} ${weightUnit}` : "—"}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5 tabular-nums">
            {weightDelta !== null
              ? `${weightDelta >= 0 ? "+" : ""}${formatWeight(weightDelta, weightUnit)} ${weightUnit} vs prev`
              : "Tap to log in Nutrition"}
          </div>
        </button>

        <Card className="p-4">
          <div className="text-[11px] font-medium text-[#9CA3AF]">7-Day Activity</div>
          <div className="flex items-center gap-1.5 mt-2.5">
            {(analyticsData?.calendar_activity ?? []).map((d) => (
              <div
                key={d.date}
                title={`${d.date}: ${d.workout_count} workout(s)`}
                className={cn(
                  "flex-1 h-7 rounded-md border flex items-center justify-center text-[10px] font-mono",
                  d.workout_count > 0
                    ? "bg-[#10B981]/25 border-[#10B981]/40 text-[#34D399]"
                    : "bg-[#0B0E14] border-white/[0.06] text-[#4B5563]"
                )}
              >
                {d.date.slice(8)}
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Main Unified Split */}
      <div className="grid lg:grid-cols-[1.2fr_1fr] gap-5">
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Today's Nutrition</h2>
              <p className="text-[11px] text-[#9CA3AF]">
                {day?.day_type === "training" ? "Training Day Targets" : "Rest Day Targets"}
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate("nutrition")}>
              Open Log →
            </Button>
          </div>
          {day ? (
            <MacroRings totals={day.totals} target={day.target} />
          ) : (
            <div className="h-36 flex items-center justify-center text-xs text-[#6B7280]">
              Loading today's targets...
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">Start Training</h2>
            <Button size="sm" variant="ghost" onClick={() => onNavigate("workout")}>
              All Routines →
            </Button>
          </div>

          {routines.length === 0 ? (
            <div className="rounded-xl bg-[#0B0E14] border border-dashed border-white/10 p-5 text-center space-y-2">
              <Dumbbell className="w-6 h-6 text-[#6B7280] mx-auto" />
              <div className="text-xs text-[#9CA3AF]">
                Create your first routine or start an empty workout.
              </div>
              <Button size="sm" onClick={() => onNavigate("workout")}>
                Open Workout Builder
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {routines.slice(0, 3).map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-[#0B0E14] border border-white/[0.06] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{r.name}</div>
                    <div className="text-[11px] text-[#6B7280]">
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

          {recentWorkouts.length > 0 && (
            <div className="pt-3 border-t border-white/[0.06] space-y-2">
              <div className="text-[11px] font-semibold uppercase text-[#6B7280]">
                Recent Sessions
              </div>
              {recentWorkouts.map((w) => (
                <div
                  key={w.id}
                  className="flex items-center justify-between text-xs py-1"
                >
                  <div className="min-w-0">
                    <span className="text-[#E5E7EB] font-medium truncate">{w.title}</span>
                    <span className="text-[#6B7280] ml-2 font-mono tabular-nums">
                      {formatDuration(w.duration_seconds)} ·{" "}
                      {Math.round(formatWeight(w.total_volume_kg, weightUnit))} {weightUnit}
                    </span>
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
      </div>

      <AiMealParserModal
        open={aiOpen}
        onOpenChange={setAiOpen}
        mealSlot="lunch"
        loggedDate={today}
        onOpenSettings={() => onNavigate("settings")}
      />
    </div>
  );
}
