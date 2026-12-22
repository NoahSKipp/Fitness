import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  ReferenceArea,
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
  "#10B981",
  "#A855F7",
  "#F59E0B",
  "#06B6D4",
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

  const uniqueExercises = Array.from(colorMap.entries());

  return (
    <>
    <div
      role={points.length >= 2 ? "button" : undefined}
      tabIndex={points.length >= 2 ? 0 : undefined}
      onClick={() => points.length >= 2 && setDetailOpen(true)}
      onKeyDown={(e) => e.key === "Enter" && points.length >= 2 && setDetailOpen(true)}
      className={cn(
        "relative rounded-2xl bg-[#0d0c0a] border border-white/[0.06] overflow-hidden",
        points.length >= 2 && "cursor-pointer active:bg-[#14120f] transition-colors",
        compact ? "p-2.5" : "p-3.5",
        className
      )}
    >
      {/* Top HR Summary Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          {avgBpm ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/25 px-2.5 py-0.5 text-xs font-mono font-semibold text-rose-300">
              <Heart className="w-3 h-3 fill-rose-400 text-rose-400" />
              {avgBpm} avg
            </span>
          ) : null}
          {maxBpm ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] border border-white/[0.07] px-2 py-0.5 text-xs font-mono text-[#d8d0c8]">
              Max {maxBpm}
            </span>
          ) : null}
          {minBpm ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.05] border border-white/[0.07] px-2 py-0.5 text-xs font-mono text-[#a39a91]">
              Min {minBpm}
            </span>
          ) : null}
          {activeCaloriesKcal ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/20 px-2 py-0.5 text-xs font-mono text-amber-300">
              <Flame className="w-3 h-3" />
              {Math.round(activeCaloriesKcal)} kcal
            </span>
          ) : null}
        </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8a8178]">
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
                  <stop offset="0%" stopColor="#F43F5E" stopOpacity={0.38} />
                  <stop offset="100%" stopColor="#F43F5E" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="t"
                type="number"
                domain={[0, totalDuration]}
                tickFormatter={formatOffset}
                tick={{ fill: "#8a8178", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
                minTickGap={36}
              />
              <YAxis
                domain={["dataMin - 8", "dataMax + 8"]}
                tick={{ fill: "#8a8178", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              {timeline.map((seg, i) => (
                <ReferenceArea
                  key={`band-${seg.exercise_name}-${i}`}
                  x1={seg.start_offset_sec}
                  x2={Math.max(seg.end_offset_sec, seg.start_offset_sec + 15)}
                  fill={colorMap.get(seg.exercise_name) ?? "var(--color-accent)"}
                  fillOpacity={0.16}
                  stroke="none"
                  ifOverflow="hidden"
                />
              ))}
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as ChartPoint;
                  return (
                    <div className="rounded-xl bg-[#1d1a18] border border-white/[0.12] px-2.5 py-1.5 shadow-xl text-xs">
                      <div className="flex items-center gap-1.5 font-mono font-bold text-rose-300">
                        <Heart className="w-3 h-3 fill-rose-400 text-rose-400" />
                        {p.bpm} BPM
                        <span className="text-[#8a8178] font-normal">· {p.label}</span>
                      </div>
                      {p.exerciseName && (
                        <div className="text-xs text-[#ece7e1] mt-0.5 truncate max-w-[180px]">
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
                stroke="#F43F5E"
                strokeWidth={2}
                fill="url(#anvilHrGrad)"
                dot={false}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Exercise Timeline Bar */}
      {timeline.length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          <div className="relative h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
            {timeline.map((seg, i) => {
              const leftPct = Math.max(0, Math.min(100, (seg.start_offset_sec / totalDuration) * 100));
              const rawWidthPct = ((Math.max(15, seg.end_offset_sec - seg.start_offset_sec)) / totalDuration) * 100;
              const widthPct = Math.max(2, Math.min(100 - leftPct, rawWidthPct));
              const color = colorMap.get(seg.exercise_name) ?? "var(--color-accent)";
              return (
                <div
                  key={`${seg.exercise_name}-${i}`}
                  title={`${seg.exercise_name} (${formatOffset(seg.start_offset_sec)} – ${formatOffset(seg.end_offset_sec)})`}
                  className="absolute top-0 bottom-0 rounded-full opacity-90"
                  style={{
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    backgroundColor: color,
                  }}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {uniqueExercises.slice(0, compact ? 4 : 8).map(([name, color]) => (
              <span key={name} className="inline-flex items-center gap-1 text-xs text-[#a39a91]">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: color }} />
                <span className="truncate max-w-[130px]">{name}</span>
              </span>
            ))}
          </div>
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
    </>
  );
}
