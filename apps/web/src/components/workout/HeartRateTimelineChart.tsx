import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronRight, Flame, Heart, Watch } from "lucide-react";
import type { ExerciseTimelineSegment, HeartRateSample } from "../../lib/types";
import { cn } from "../ui/primitives";
import { HeartRateDetailModal } from "./HeartRateDetailModal";

const SEGMENT_COLORS = [
  "var(--color-accent)",
  "var(--color-success)",
  "#A855F7",
  "var(--color-warning)",
  "var(--color-water)",
  "#EC4899",
  "#F97316",
  "#6366F1",
];

function formatOffset(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

interface ChartPoint {
  t: number;
  label: string;
  bpm: number;
  exerciseName: string | null;
}

export function HeartRateTimelineChart({
  avgBpm,
  maxBpm,
  minBpm,
  activeCaloriesKcal,
  deviceName,
  startTime,
  durationSeconds,
  samples = [],
  timeline = [],
  compact = false,
  className,
}: {
  avgBpm: number | null | undefined;
  maxBpm?: number | null;
  minBpm?: number | null;
  activeCaloriesKcal?: number | null;
  deviceName?: string | null;
  startTime?: string | null;
  durationSeconds?: number;
  samples?: HeartRateSample[];
  timeline?: ExerciseTimelineSegment[];
  compact?: boolean;
  className?: string;
}) {
  const [detailOpen, setDetailOpen] = useState(false);
  const hasAnyHr = Boolean(avgBpm || maxBpm || (samples && samples.length > 0));

  const { points, totalDuration, colorMap } = useMemo(() => {
    const startMs = startTime ? new Date(startTime).getTime() : samples[0] ? new Date(samples[0].timestamp).getTime() : 0;
    const exerciseNames: string[] = [];
    const cMap = new Map<string, string>();
    for (const seg of timeline) {
      if (!cMap.has(seg.exercise_name)) {
        cMap.set(seg.exercise_name, SEGMENT_COLORS[exerciseNames.length % SEGMENT_COLORS.length]);
        exerciseNames.push(seg.exercise_name);
      }
    }

    const mapped: ChartPoint[] = samples
      .map((s) => {
        const ms = new Date(s.timestamp).getTime();
        const t = Math.max(0, Math.round((ms - startMs) / 1000));
        const activeSeg = timeline.find(
          (seg) => t >= seg.start_offset_sec - 5 && t <= seg.end_offset_sec + 5
        );
        return {
          t,
          label: formatOffset(t),
          bpm: s.bpm,
          exerciseName: activeSeg?.exercise_name ?? null,
        };
      })
      .sort((a, b) => a.t - b.t);

    const maxSampleT = mapped.length > 0 ? mapped[mapped.length - 1].t : 0;
    const maxTimelineT = timeline.length > 0 ? timeline[timeline.length - 1].end_offset_sec : 0;
    const dur = Math.max(60, durationSeconds ?? 0, maxSampleT, maxTimelineT);

    return { points: mapped, totalDuration: dur, colorMap: cMap };
  }, [samples, timeline, startTime, durationSeconds]);

  if (!hasAnyHr) return null;

  return (
    <div className="contents" onClick={(e) => e.stopPropagation()}>
    <div
      role={points.length >= 2 ? "button" : undefined}
      tabIndex={points.length >= 2 ? 0 : undefined}
      onClick={() => points.length >= 2 && setDetailOpen(true)}
      onKeyDown={(e) => e.key === "Enter" && points.length >= 2 && setDetailOpen(true)}
      className={cn(
        "relative rounded-2xl bg-well border border-ink/[0.06] overflow-hidden",
        points.length >= 2 && "cursor-pointer active:bg-canvas transition-colors",
        compact ? "p-2.5" : "p-3.5",
        className
      )}
    >
      {/* Top HR Summary Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          {avgBpm ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-heart/15 border border-heart/25 px-2.5 py-0.5 text-xs font-mono font-semibold text-heart">
              <Heart className="w-3 h-3 fill-heart text-heart" />
              {avgBpm} avg
            </span>
          ) : null}
          {maxBpm ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-ink/[0.05] border border-ink/[0.07] px-2 py-0.5 text-xs font-mono text-ink-soft">
              Max {maxBpm}
            </span>
          ) : null}
          {minBpm ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-ink/[0.05] border border-ink/[0.07] px-2 py-0.5 text-xs font-mono text-ink-muted">
              Min {minBpm}
            </span>
          ) : null}
          {activeCaloriesKcal ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 border border-warning/20 px-2 py-0.5 text-xs font-mono text-warning">
              <Flame className="w-3 h-3" />
              {Math.round(activeCaloriesKcal)} kcal
            </span>
          ) : null}
        </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-faint">
          {deviceName && (
            <>
              <Watch className="w-3 h-3" />
              {deviceName}
            </>
          )}
          {points.length >= 2 && <ChevronRight className="w-4 h-4" />}
        </span>
      </div>

      {/* Heart Rate Area Chart */}
      {points.length >= 2 && (
        <div className={cn("w-full", compact ? "h-28" : "h-36")}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
              <defs>
                <linearGradient id="anvilHrGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-danger)" stopOpacity={0.38} />
                  <stop offset="100%" stopColor="var(--color-danger)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="t"
                type="number"
                domain={[0, totalDuration]}
                tickFormatter={formatOffset}
                tick={{ fill: "var(--color-ink-faint)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                minTickGap={36}
              />
              <YAxis
                domain={["dataMin - 8", "dataMax + 8"]}
                tick={{ fill: "var(--color-ink-faint)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as ChartPoint;
                  return (
                    <div className="rounded-xl bg-raised border border-ink/[0.12] px-2.5 py-1.5 shadow-xl text-xs">
                      <div className="flex items-center gap-1.5 font-mono font-bold text-heart">
                        <Heart className="w-3 h-3 fill-heart text-heart" />
                        {p.bpm} BPM
                        <span className="text-ink-faint font-normal">· {p.label}</span>
                      </div>
                      {p.exerciseName && (
                        <div className="text-xs text-ink-soft mt-0.5 truncate max-w-[180px]">
                          {p.exerciseName}
                        </div>
                      )}
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="bpm"
                stroke="var(--color-danger)"
                strokeWidth={2}
                fill="url(#anvilHrGrad)"
                dot={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

    </div>
    {points.length >= 2 && (
      <HeartRateDetailModal
        open={detailOpen}
        onOpenChange={setDetailOpen}
        points={points}
        totalDuration={totalDuration}
        timeline={timeline}
        colorMap={colorMap}
        avgBpm={avgBpm}
        maxBpm={maxBpm}
        minBpm={minBpm}
        activeCaloriesKcal={activeCaloriesKcal}
      />
    )}
    </div>
  );
}
