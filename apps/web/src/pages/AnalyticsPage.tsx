import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  Flame,
  Hexagon as Radar2,
  PersonStanding,
  Scale,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { MUSCLE_GROUPS, MUSCLE_GROUP_LABELS, formatWeight, type MuscleGroup } from "@anvil/shared";
import { apiGet } from "../lib/api";
import { useBackHandler } from "../lib/back-navigation";
import { MuscleDetails, type MuscleDays } from "../components/workout/MuscleDetails";
import { MuscleMap } from "../components/workout/MuscleMap";
import { useAuthStore } from "../stores/auth-store";
import { YearReviewCard } from "../components/year/YearReview";
import { RanksCard } from "../components/social/RanksCard";
import { Badge, Card, PageHeader, SegmentedTabs, SelectNative, cn } from "../components/ui/primitives";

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
  pr_count?: number;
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

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Weekly body graphic: week navigation, day chips, heat map and sets per muscle. */
const BODY_PERIODS = [7, 14, 30, 60, 90] as const;

function PeriodSelect({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <SelectNative
      aria-label="Body map period"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-9 w-auto shrink-0 rounded-lg py-0 pl-3 pr-8 text-sm"
    >
      {BODY_PERIODS.map((n) => (
        <option key={n} value={n}>
          {n === 7 ? "7 days" : `Last ${n} days`}
        </option>
      ))}
    </SelectNative>
  );
}

function BodyDistribution() {
  const [period, setPeriod] = useState<number>(7);
  const rolling = period > 7;
  const [weekOffset, setWeekOffset] = useState(0);
  const [picked, setPicked] = useState<string[] | null>(null);
  const monday = new Date();
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + weekOffset * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const endIso = rolling ? isoDate(new Date()) : isoDate(sunday);

  const { data } = useQuery({
    queryKey: ["analytics", "muscle-days", "range", period, endIso],
    queryFn: () =>
      apiGet<MuscleDays>(
        `/api/v1/workouts/analytics/muscle-days?details=1&days=${period}&end=${endIso}`
      ),
  });
  useEffect(() => setPicked(null), [endIso, period]);

  // Recovery: when each muscle was last trained (last 30 days)
  const { data: recent } = useQuery({
    queryKey: ["analytics", "muscle-days", "recent30"],
    queryFn: () =>
      apiGet<{ days: Array<{ date: string; muscles: Record<string, number> }> }>(
        "/api/v1/workouts/analytics/muscle-days?days=30"
      ),
    staleTime: 5 * 60_000,
  });
  const lastTrained = new Map<string, number>();
  const todayMs = new Date(`${isoDate(new Date())}T12:00:00`).getTime();
  for (const d of recent?.days ?? []) {
    const ago = Math.round((todayMs - new Date(`${d.date}T12:00:00`).getTime()) / 86400000);
    for (const [m, n] of Object.entries(d.muscles)) {
      if (n >= 1 && (!lastTrained.has(m) || ago < lastTrained.get(m)!)) lastTrained.set(m, ago);
    }
  }

  const days = data?.days ?? [];
  const selected = new Set(picked ?? days.filter((d) => Object.keys(d.muscles).length > 0).map((d) => d.date));
  const totals: Partial<Record<MuscleGroup, number>> = {};
  for (const d of days) {
    if (!selected.has(d.date)) continue;
    for (const [m, n] of Object.entries(d.muscles)) totals[m as MuscleGroup] = (totals[m as MuscleGroup] ?? 0) + n;
  }
  const rows = MUSCLE_GROUPS.map((m) => ({ m, sets: totals[m] ?? 0 })).sort((a, b) => b.sets - a.sets);
  const totalSets = rows.reduce((n, r) => n + r.sets, 0);
  const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "long" });
  const label = rolling
    ? `Last ${period} days`
    : `${monday.getDate()}–${sunday.getDate()} ${sunday.toLocaleDateString(undefined, { month: "long", year: "numeric" })}`;
  const weeks = period / 7;

  return (
    <Card className="p-4 space-y-4">
      <div className="flex justify-end">
        <PeriodSelect value={period} onChange={setPeriod} />
      </div>
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Previous week" disabled={rolling} onClick={() => setWeekOffset((w) => w - 1)} className="p-2 text-ink cursor-pointer disabled:opacity-0">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <span className="text-sm font-semibold text-ink" title={rolling ? undefined : `${fmt(monday)} – ${fmt(sunday)}`}>{label}</span>
        <button
          type="button"
          aria-label="Next week"
          disabled={rolling || weekOffset >= 0}
          onClick={() => setWeekOffset((w) => Math.min(0, w + 1))}
          className={cn("p-2 text-ink cursor-pointer", rolling ? "disabled:opacity-0" : "disabled:opacity-30")}
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>
      {!rolling && <div className="grid grid-cols-7 gap-1.5">
        {days.map((d) => {
          const on = selected.has(d.date);
          const dt = new Date(`${d.date}T12:00:00`);
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => {
                const cur = new Set(selected);
                if (cur.has(d.date)) cur.delete(d.date);
                else cur.add(d.date);
                setPicked(Array.from(cur));
              }}
              className="flex flex-col items-center gap-1 rounded-xl bg-ink/[0.05] py-2 cursor-pointer"
            >
              <span className="text-xs uppercase text-ink-faint">{dt.toLocaleDateString(undefined, { weekday: "short" })}</span>
              <span className={cn("flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums", on ? "bg-primary text-on-primary" : "text-ink-muted")}>
                {dt.getDate()}
              </span>
              <span className={cn("h-1 w-1 rounded-full", Object.keys(d.muscles).length > 0 ? "bg-accent" : "bg-transparent")} />
            </button>
          );
        })}
      </div>}
      <MuscleMap
        activeMuscles={totals}
        frameless
        hideLegend
        renderDetails={data?.entries && ((region) => <MuscleDetails region={region} data={data} include={(d) => selected.has(d)} />)}
      />
      <div className="-mx-4 -mb-4 rounded-b-2xl overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_4rem] gap-2 bg-ink/[0.06] px-4 py-3 text-sm text-ink-muted">
          <span>Muscle</span>
          <span>Last trained</span>
          <span className="text-right">Sets</span>
        </div>
        <div className="divide-y divide-ink/[0.06]">
          <div className="grid grid-cols-[1fr_auto_4rem] gap-2 px-4 py-3 text-base font-semibold text-ink">
            <span>Total</span>
            <span />
            <span className="text-right tabular-nums">{Math.round(totalSets * 10) / 10}</span>
          </div>
          {rows.map((r) => {
            const ago = lastTrained.get(r.m);
            const tone =
              r.sets === 0 ? "text-ink-faint" : r.sets / weeks < 10 ? "text-warning" : r.sets / weeks <= 20 ? "text-success" : "text-heart";
            return (
              <div key={r.m} className="grid grid-cols-[1fr_auto_4rem] items-center gap-2 px-4 py-3 text-base">
                <span className={r.sets > 0 ? "text-ink" : "text-ink-faint"}>{MUSCLE_GROUP_LABELS[r.m]}</span>
                <span className={cn("text-xs", ago === undefined ? "text-ink-faint" : ago <= 1 ? "text-warning" : "text-ink-muted")}>
                  {ago === undefined ? "30d+" : ago === 0 ? "today" : `${ago}d ago`}
                </span>
                <span className={cn("text-right font-semibold tabular-nums", tone)}>{Math.round(r.sets * 10) / 10}</span>
              </div>
            );
          })}
          <p className="px-4 py-3 text-xs text-ink-faint">
            Sets are coloured against the 10-20 hard sets per muscle per week range that research links to the best hypertrophy
            return (Schoenfeld et al. 2017){rolling ? `; for the ${period}-day view the colour uses your average per week` : ""}. Muscles trained today or yesterday are likely still recovering.
          </p>
        </div>
      </div>
    </Card>
  );
}

type StatView = "sets" | "radar" | "body" | "lifts" | "volume" | "consistency" | "trend" | "records";

export function AnalyticsPage() {
  const [view, setViewState] = useState<StatView | null>(null);
  // Remember where the list was scrolled so Back returns there instead of the top.
  const savedScroll = useRef<number | null>(null);
  const setView = (next: StatView | null) => {
    if (next !== null) {
      savedScroll.current = window.scrollY;
      window.scrollTo({ top: 0 });
    }
    setViewState(next);
  };
  useLayoutEffect(() => {
    if (view === null && savedScroll.current !== null) {
      window.scrollTo({ top: savedScroll.current });
      savedScroll.current = null;
    }
  }, [view]);
  useBackHandler(view !== null, () => {
    setView(null);
    return true;
  });
  const [selectedDays, setSelectedDays] = useState<string[]>([]);
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const [range, setRange] = useState<"7" | "30" | "90" | "365" | "all">("30");
  const { data: firstInfo } = useQuery({
    queryKey: ["analytics", "first-workout"],
    queryFn: () => apiGet<{ first_workout_date: string | null }>("/api/v1/workouts/analytics/summary?days=7"),
    staleTime: 10 * 60_000,
  });
  const days =
    range === "all"
      ? Math.min(
          3650,
          Math.max(
            30,
            firstInfo?.first_workout_date
              ? Math.ceil((Date.now() - Date.parse(firstInfo.first_workout_date)) / 86400_000) + 1
              : 365
          )
        )
      : Number(range);
  const [selectedExId, setSelectedExId] = useState<string>("");
  const bodyPeriod = days;
  const { data: muscleDays } = useQuery({
    queryKey: ["analytics", "muscle-days", "landing", bodyPeriod],
    queryFn: () =>
      apiGet<MuscleDays>(
        `/api/v1/workouts/analytics/muscle-days?details=1&days=${bodyPeriod}`
      ),
  });
  useEffect(() => setSelectedDays([]), [bodyPeriod]);
  useEffect(() => {
    // default: every day that had training
    if (muscleDays && selectedDays.length === 0) {
      const trained = muscleDays.days.filter((d) => Object.keys(d.muscles).length > 0).map((d) => d.date);
      if (trained.length) setSelectedDays(trained);
    }
  }, [muscleDays, selectedDays.length]);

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
    backgroundColor: "var(--color-surface)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: "8px",
    fontSize: "12px",
  };

  const rangeTabs = (
          <SegmentedTabs
            fullWidthMobile={false}
            items={[
              { id: "7", label: "7D" },
              { id: "30", label: "30D" },
              { id: "90", label: "90D" },
              { id: "365", label: "1Y" },
              { id: "all", label: "All" },
            ]}
            value={range}
            onChange={(id) => setRange(id as typeof range)}
          />
  );

  const bodyActive: Partial<Record<MuscleGroup, number>> = {};
  const selectedSet = new Set(selectedDays);
  for (const d of muscleDays?.days ?? []) {
    if (bodyPeriod <= 14 && !selectedSet.has(d.date)) continue;
    for (const [m, n] of Object.entries(d.muscles)) {
      bodyActive[m as MuscleGroup] = (bodyActive[m as MuscleGroup] ?? 0) + n;
    }
  }
  const views: Array<{ id: StatView; title: string; desc: string; icon: typeof Trophy; node: React.ReactNode }> = [
    {
      id: "sets",
      title: "Sets per muscle group",
      desc: "Number of sets logged for each muscle group.",
      icon: BarChart3,
      node: (<><Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink">Weekly Sets by Muscle Group</h2>
          {muscleData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-ink-faint">
              No muscle data yet.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={muscleData} layout="vertical" margin={{ left: 0, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis type="number" stroke="var(--color-ink-faint)" fontSize={11} />
                  <YAxis type="category" dataKey="muscle" stroke="var(--color-ink-muted)" fontSize={11} width={85} />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.05)" }} />
                  <Bar dataKey="weekly_sets" name="Sets / week" fill="var(--color-success)" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

</>),
    },
    {
      id: "radar",
      title: "Muscle balance (chart)",
      desc: "See how balanced your training is across muscles.",
      icon: Radar2,
      node: (<>        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink">Muscle Balance Radar</h2>
          {muscleData.length < 3 ? (
            <div className="h-60 flex items-center justify-center text-xs text-ink-faint">
              Train at least 3 muscle groups to display the balance radar.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={muscleData}>
                  <PolarGrid stroke="rgba(255,255,255,0.1)" />
                  <PolarAngleAxis dataKey="muscle" stroke="var(--color-ink-muted)" fontSize={10} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Radar name="Weekly Sets" dataKey="weekly_sets" stroke="var(--color-accent)" fill="var(--color-accent)" fillOpacity={0.35} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
</>),
    },
    {
      id: "body",
      title: "Muscle distribution (body)",
      desc: "Heat map of trained muscles over the selected range.",
      icon: PersonStanding,
      node: <BodyDistribution />,
    },
    {
      id: "lifts",
      title: "Strength progression",
      desc: "Estimated 1RM for any exercise you perform.",
      icon: TrendingUp,
      node: (<>        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <TrendingUp className="w-4 h-4 text-ink" />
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
            <div className="h-56 flex items-center justify-center text-xs text-ink-faint">
              Complete workouts with weighted lifts to chart 1RM progression.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={oneRmData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="date" stroke="var(--color-ink-faint)" fontSize={11} />
                  <YAxis stroke="var(--color-ink-faint)" fontSize={11} width={36} domain={["auto", "auto"]} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Line type="monotone" dataKey="epley" name={`Epley 1RM (${unit})`} stroke="var(--color-accent)" strokeWidth={2} />
                  <Line type="monotone" dataKey="brzycki" name={`Brzycki 1RM (${unit})`} stroke="var(--color-water)" strokeWidth={2} strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="weight" name={`Heaviest (${unit})`} stroke="var(--color-success)" strokeWidth={1.5} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

</>),
    },
    {
      id: "volume",
      title: "Volume per workout",
      desc: "Total volume lifted in each session.",
      icon: Dumbbell,
      node: (<>        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink">Total Volume per Workout ({unit})</h2>
          {volumeChart.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-ink-faint">
              No workouts logged in this range.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={volumeChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="date" stroke="var(--color-ink-faint)" fontSize={11} />
                  <YAxis stroke="var(--color-ink-faint)" fontSize={11} width={50} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="volume" name={`Volume (${unit})`} stroke="var(--color-accent)" fill="var(--color-accent)" fillOpacity={0.18} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
</>),
    },
    {
      id: "consistency",
      title: "Workout consistency",
      desc: "Which days you trained over the last weeks.",
      icon: CalendarDays,
      node: (
        <>
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-ink">Workout Consistency</h2>
        <div className="flex flex-wrap gap-1.5">
          {(summary?.calendar_activity ?? []).slice(-90).map((d) => (
            <div
              key={d.date}
              title={`${d.date}: ${d.workout_count} workout(s), ${Math.round(formatWeight(d.volume_kg, unit))} ${unit}`}
              className={cn(
                "w-4 h-4 rounded-[3px] border",
                d.workout_count === 0 && "bg-well border-ink/[0.06]",
                d.workout_count === 1 && "bg-success/50 border-success/60",
                d.workout_count >= 2 && "bg-success border-success"
              )}
            />
          ))}
        </div>
      </Card>

        </>
      ),
    },
    {
      id: "trend",
      title: "Calories, weight & strength",
      desc: "Compare intake, body weight and 1RM trends.",
      icon: Scale,
      node: (
        <>
      <Card className="p-5 space-y-3">
        <h2 className="text-sm font-semibold text-ink">
          Calorie Intake vs. Body Weight & Strength Trend
        </h2>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={unifiedData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="date" stroke="var(--color-ink-faint)" fontSize={11} />
              <YAxis yAxisId="cal" stroke="var(--color-warning)" fontSize={11} width={40} orientation="left" />
              <YAxis yAxisId="wt" stroke="var(--color-success)" fontSize={11} width={36} orientation="right" domain={["auto", "auto"]} />
              <Tooltip contentStyle={tooltipStyle} />
              <Bar yAxisId="cal" dataKey="calories" name="Calories (kcal)" fill="var(--color-warning)" fillOpacity={0.35} radius={[3, 3, 0, 0]} />
              <Line yAxisId="wt" type="monotone" dataKey="weight" name={`Body Weight (${unit})`} stroke="var(--color-success)" strokeWidth={2} connectNulls dot={false} />
              <Line yAxisId="wt" type="monotone" dataKey="oneRm" name={`1RM (${unit})`} stroke="var(--color-accent)" strokeWidth={2} connectNulls dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </Card>

        </>
      ),
    },
    {
      id: "records",
      title: "Personal records",
      desc: "Your most recent records.",
      icon: Trophy,
      node: (
        <>
      {(summary?.recent_prs?.length ?? 0) > 0 && (
        <Card className="p-5 space-y-3">
          <h2 className="text-sm font-semibold text-ink">Recent Personal Records</h2>
          <div className="divide-y divide-ink/[0.06]">
            {summary?.recent_prs.slice(0, 10).map((pr) => (
              <div key={pr.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-ink">{pr.exercise_name}</span>
                  <span className="text-ink-muted ml-2 capitalize">
                    {pr.record_type.replace(/_/g, " ")}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-ink-faint">{new Date(pr.achieved_at).toLocaleDateString()}</span>
                  <Badge tone="amber">
                    {formatWeight(pr.value, unit)} {unit}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
          {(summary?.recent_prs?.length ?? 0) === 0 && (
            <Card className="p-5 text-sm text-ink-muted">No records in this range yet.</Card>
          )}
        </>
      ),
    },
  ];
  const active = views.find((v) => v.id === view);

  if (active) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setView(null)}
            className="inline-flex items-center gap-2 text-lg font-bold text-ink cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
            {active.title}
          </button>
        </div>
        {active.id !== "body" && <div className="flex justify-end">{rangeTabs}</div>}
        {active.node}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Statistics" actions={rangeTabs} />

      <RanksCard />
      <YearReviewCard />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-4">
          <div className="text-xs text-ink-muted">Workouts ({range === "all" ? "all time" : days === 365 ? "1Y" : `${days}d`})</div>
          <div className="font-stat text-3xl font-semibold text-ink tabular-nums mt-1">
            {summary?.total_workouts ?? 0}
          </div>
          <div className="text-xs text-ink-faint mt-0.5">
            {summary?.workouts_per_week ?? 0} / week avg
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-ink-muted">Total Tonnage</div>
          <div className="font-stat text-3xl font-semibold text-ink tabular-nums mt-1">
            {Math.round(formatWeight(summary?.total_volume_kg ?? 0, unit)).toLocaleString()}
          </div>
          <div className="text-xs text-ink-faint mt-0.5">{unit} lifted</div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Flame className="w-3.5 h-3.5 text-warning" /> Current Streak
          </div>
          <div className="font-stat text-3xl font-semibold text-ink tabular-nums mt-1">
            {summary?.current_streak_days ?? 0}d
          </div>
          <div className="text-xs text-ink-faint mt-0.5">
            Longest: {summary?.longest_streak_days ?? 0}d
          </div>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-1.5 text-xs text-ink-muted">
            <Trophy className="w-3.5 h-3.5 text-warning" /> Personal Records
          </div>
          <div className="font-stat text-3xl font-semibold text-warning tabular-nums mt-1">
            {(summary?.pr_count ?? summary?.recent_prs?.length ?? 0).toLocaleString()}
          </div>
          <div className="text-xs text-ink-faint mt-0.5">{summary?.total_sets ?? 0} total sets</div>
        </Card>
      </div>


      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-ink">Body graphic</h2>
        </div>
        {bodyPeriod <= 14 && <div className="grid grid-cols-7 gap-1.5">
          {(muscleDays?.days ?? []).map((d) => {
            const on = selectedSet.has(d.date);
            const dt = new Date(`${d.date}T12:00:00`);
            return (
              <button
                key={d.date}
                type="button"
                onClick={() =>
                  setSelectedDays((cur) => (cur.includes(d.date) ? cur.filter((x) => x !== d.date) : [...cur, d.date]))
                }
                className="flex flex-col items-center gap-1 rounded-xl bg-ink/[0.05] py-2 cursor-pointer"
              >
                <span className="text-xs uppercase text-ink-faint">
                  {dt.toLocaleDateString(undefined, { weekday: "short" })}
                </span>
                <span
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums",
                    on ? "bg-primary text-on-primary" : "text-ink-muted"
                  )}
                >
                  {dt.getDate()}
                </span>
                <span
                  className={cn(
                    "h-1 w-1 rounded-full",
                    Object.keys(d.muscles).length > 0 ? "bg-accent" : "bg-transparent"
                  )}
                />
              </button>
            );
          })}
        </div>}
        <MuscleMap
          activeMuscles={bodyActive}
          frameless
          hideLegend
          renderDetails={
            muscleDays?.entries &&
            ((region) => (
              <MuscleDetails region={region} data={muscleDays} include={(d) => bodyPeriod > 14 || selectedSet.has(d)} />
            ))
          }
        />
      </Card>

      <div>
        <h2 className="text-lg font-bold text-ink mb-1">Advanced statistics</h2>
        <div className="divide-y divide-ink/[0.06]">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setView(v.id)}
              className="flex w-full items-center gap-4 py-4 text-left cursor-pointer"
            >
              <v.icon className="w-6 h-6 shrink-0 text-ink" />
              <div className="min-w-0 flex-1">
                <div className="text-base font-semibold text-ink">{v.title}</div>
                <div className="text-sm text-ink-muted">{v.desc}</div>
              </div>
              <ChevronRight className="w-5 h-5 shrink-0 text-ink-faint" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
