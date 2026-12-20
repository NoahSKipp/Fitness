import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Award, Flame, TrendingUp } from "lucide-react";
import { MUSCLE_GROUP_LABELS, formatWeight, type MuscleGroup } from "@ironspark/shared";
import { apiGet } from "../lib/api";
import { useAuthStore } from "../stores/auth-store";
import { Badge, Card, SelectNative, cn } from "../components/ui/primitives";

interface WorkoutAnalyticsSummary {
  total_workouts: number;
  workouts_per_week: number;
  total_volume_kg: number;
  total_sets: number;
  current_streak_days: number;
  longest_streak_days: number;
  muscle_distribution: Array<{
    muscle_group: string;
    total_sets: number;
    weekly_sets: number;
    total_volume_kg: number;
  }>;
  volume_series: Array<{
    workout_id: string;
    title: string;
    date: string;
    volume_kg: number;
    total_sets: number;
  }>;
  calendar_activity: Array<{ date: string; workout_count: number; volume_kg: number }>;
  performed_exercises: Array<{
    exercise_id: string;
    exercise_name: string;
    sets_logged: number;
    best_1rm_kg: number;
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

interface UnifiedAnalytics {
  timeline: Array<{
    date: string;
    calories_kcal: number | null;
    protein_g: number | null;
    weight_kg: number | null;
    weight_trend_kg: number | null;
    workout_volume_kg: number | null;
    tracked_1rm_kg: number | null;
  }>;
}

interface ExerciseProgression {
  progression: Array<{
    date: string;
    epley_1rm_kg: number;
    brzycki_1rm_kg: number;
    best_weight_kg: number;
  }>;
}

export function AnalyticsPage() {
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const [days, setDays] = useState(30);
  const [selectedExId, setSelectedExId] = useState<string>("");

  const { data: summary } = useQuery({
    queryKey: ["analytics", "workouts", days],
    queryFn: () => apiGet<WorkoutAnalyticsSummary>(`/api/v1/workouts/analytics/summary?days=${days}`),
  });

  useEffect(() => {
    if (!selectedExId && summary?.performed_exercises?.length) {
      setSelectedExId(summary.performed_exercises[0].exercise_id);
    }
  }, [selectedExId, summary]);

  const { data: exHist } = useQuery({
    queryKey: ["exercise-history", selectedExId],
    queryFn: () => apiGet<ExerciseProgression>(`/api/v1/exercises/${selectedExId}/history?limit=60`),
    enabled: Boolean(selectedExId),
  });

  const { data: unified } = useQuery({
    queryKey: ["analytics", "unified", days, selectedExId],
    queryFn: () =>
      apiGet<UnifiedAnalytics>(
        `/api/v1/analytics/unified?days=${days}${selectedExId ? `&exercise_id=${selectedExId}` : ""}`
      ),
  });

  const volumeChart = (summary?.volume_series ?? []).map((v) => ({
    date: v.date.slice(5),
    volume: Math.round(formatWeight(v.volume_kg, unit)),
    title: v.title,
  }));

  const muscleData = (summary?.muscle_distribution ?? []).slice(0, 8).map((m) => ({
    muscle: MUSCLE_GROUP_LABELS[m.muscle_group as MuscleGroup] ?? m.muscle_group,
    weekly_sets: m.weekly_sets,
    volume: Math.round(formatWeight(m.total_volume_kg, unit)),
  }));

  const oneRmData = (exHist?.progression ?? []).map((p) => ({
    date: p.date.slice(5),
    epley: formatWeight(p.epley_1rm_kg, unit),
    brzycki: formatWeight(p.brzycki_1rm_kg, unit),
    weight: formatWeight(p.best_weight_kg, unit),
  }));

  const unifiedData = (unified?.timeline ?? []).map((t) => ({
    date: t.date.slice(5),
    calories: t.calories_kcal,
    weight: t.weight_trend_kg !== null ? formatWeight(t.weight_trend_kg, unit) : null,
    oneRm: t.tracked_1rm_kg !== null ? formatWeight(t.tracked_1rm_kg, unit) : null,
  }));

  const tooltipStyle = {
    backgroundColor: "#121721",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: "8px",
    fontSize: "12px",
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Analytics</h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Estimated 1RM curves, muscle volume balance, consistency streaks & nutrition correlations.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-[#121721] border border-white/[0.06] p-1 w-fit">
          {[7, 30, 90, 365].map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-semibold font-mono cursor-pointer transition-colors",
                days === d ? "bg-[#2563EB] text-white" : "text-[#9CA3AF] hover:text-white"
              )}
            >
              {d === 365 ? "1Y" : `${d}D`}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="text-[11px] text-[#9CA3AF]">Workouts ({days === 365 ? "1Y" : `${days}d`})</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {summary?.total_workouts ?? 0}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">
            {summary?.workouts_per_week ?? 0} / week avg
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-[11px] text-[#9CA3AF]">Total Tonnage</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {Math.round(formatWeight(summary?.total_volume_kg ?? 0, unit)).toLocaleString()}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">{unit} lifted</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
            <Flame className="w-3.5 h-3.5 text-[#F59E0B]" /> Current Streak
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {summary?.current_streak_days ?? 0}d
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">
            Longest: {summary?.longest_streak_days ?? 0}d
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
            <Award className="w-3.5 h-3.5 text-[#10B981]" /> Personal Records
          </div>
          <div className="font-mono text-2xl font-bold text-[#34D399] tabular-nums mt-1">
            {summary?.recent_prs?.length ?? 0}
          </div>
          <div className="text-[11px] text-[#6B7280] mt-0.5">{summary?.total_sets ?? 0} total sets</div>
        </Card>
      </div>

      {/* Consistency Heatmap */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">Workout Consistency</h2>
        <div className="flex flex-wrap gap-1.5">
          {(summary?.calendar_activity ?? []).slice(-90).map((d) => (
            <div
              key={d.date}
              title={`${d.date}: ${d.workout_count} workout(s), ${Math.round(formatWeight(d.volume_kg, unit))} ${unit}`}
              className={cn(
                "w-4 h-4 rounded-[3px] border",
                d.workout_count === 0 && "bg-[#0B0E14] border-white/[0.06]",
                d.workout_count === 1 && "bg-[#10B981]/50 border-[#10B981]/60",
                d.workout_count >= 2 && "bg-[#10B981] border-[#34D399]"
              )}
            />
          ))}
        </div>
      </Card>

      {/* Estimated 1RM & Volume Charts */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <TrendingUp className="w-4 h-4 text-[#3B82F6]" />
              Estimated 1RM Progression
            </div>
            {(summary?.performed_exercises?.length ?? 0) > 0 && (
              <SelectNative
                value={selectedExId}
                onChange={(e) => setSelectedExId(e.target.value)}
                className="h-8 w-44 text-xs"
              >
                {summary?.performed_exercises.map((ex) => (
                  <option key={ex.exercise_id} value={ex.exercise_id}>
                    {ex.exercise_name}
                  </option>
                ))}
              </SelectNative>
            )}
          </div>
          {oneRmData.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#6B7280]">
              Complete workouts with weighted lifts to chart 1RM progression.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={oneRmData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="date" stroke="#6B7280" fontSize={11} />
                  <YAxis stroke="#6B7280" fontSize={11} domain={["auto", "auto"]} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="epley" name={`Epley 1RM (${unit})`} stroke="#3B82F6" strokeWidth={2} />
                  <Line type="monotone" dataKey="brzycki" name={`Brzycki 1RM (${unit})`} stroke="#06B6D4" strokeWidth={2} strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="weight" name={`Heaviest (${unit})`} stroke="#10B981" strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Total Volume per Workout ({unit})</h2>
          {volumeChart.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#6B7280]">
              No workouts logged in this range.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={volumeChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="date" stroke="#6B7280" fontSize={11} />
                  <YAxis stroke="#6B7280" fontSize={11} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="volume" name={`Volume (${unit})`} stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.18} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Muscle Distribution Radar + Bars */}
      <div className="grid lg:grid-cols-2 gap-4">
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Weekly Sets by Muscle Group</h2>
          {muscleData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-[#6B7280]">
              No muscle data yet.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={muscleData} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis type="number" stroke="#6B7280" fontSize={11} />
                  <YAxis type="category" dataKey="muscle" stroke="#9CA3AF" fontSize={11} width={85} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="weekly_sets" name="Sets / week" fill="#10B981" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Muscle Balance Radar</h2>
          {muscleData.length < 3 ? (
            <div className="h-60 flex items-center justify-center text-xs text-[#6B7280]">
              Train at least 3 muscle groups to display the balance radar.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={muscleData}>
                  <PolarGrid stroke="rgba(255,255,255,0.1)" />
                  <PolarAngleAxis dataKey="muscle" stroke="#9CA3AF" fontSize={10} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Radar name="Weekly Sets" dataKey="weekly_sets" stroke="#3B82F6" fill="#3B82F6" fillOpacity={0.35} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      {/* Unified Calorie vs Weight & Body Weight vs Strength */}
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">
          Calorie Intake vs. Body Weight & Strength Trend
        </h2>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={unifiedData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="date" stroke="#6B7280" fontSize={11} />
              <YAxis yAxisId="cal" stroke="#F59E0B" fontSize={11} orientation="left" />
              <YAxis yAxisId="wt" stroke="#10B981" fontSize={11} orientation="right" domain={["auto", "auto"]} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar yAxisId="cal" dataKey="calories" name="Calories (kcal)" fill="#F59E0B" fillOpacity={0.35} radius={[3, 3, 0, 0]} />
              <Line yAxisId="wt" type="monotone" dataKey="weight" name={`Body Weight (${unit})`} stroke="#10B981" strokeWidth={2} connectNulls dot={false} />
              <Line yAxisId="wt" type="monotone" dataKey="oneRm" name={`1RM (${unit})`} stroke="#3B82F6" strokeWidth={2} connectNulls dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Recent PRs */}
      {(summary?.recent_prs?.length ?? 0) > 0 && (
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-white">Recent Personal Records</h2>
          <div className="divide-y divide-white/[0.06]">
            {summary?.recent_prs.slice(0, 10).map((pr) => (
              <div key={pr.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-white">{pr.exercise_name}</span>
                  <span className="text-[#9CA3AF] ml-2 capitalize">
                    {pr.record_type.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[#6B7280]">{new Date(pr.achieved_at).toLocaleDateString()}</span>
                  <Badge tone="emerald">
                    {formatWeight(pr.value, unit)} {unit}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
