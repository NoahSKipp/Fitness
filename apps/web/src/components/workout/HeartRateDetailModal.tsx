import { useMemo, useRef, useState } from "react";
import { Flame, Heart } from "lucide-react";
import type { ExerciseTimelineSegment } from "../../lib/types";
import { Modal } from "../ui/primitives";

export interface HrPoint {
  t: number;
  bpm: number;
}

function fmt(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}h ${m}min` : `${m} min`;
}

function initials(name: string): string {
  const parts = name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase();
}

const W = 340;
const H = 220;
const PAD_L = 30;
const PAD_R = 6;

export function HeartRateDetailModal({
  open,
  onOpenChange,
  points,
  totalDuration,
  timeline,
  colorMap,
  avgBpm,
  maxBpm,
  minBpm,
  activeCaloriesKcal,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  points: HrPoint[];
  totalDuration: number;
  timeline: ExerciseTimelineSegment[];
  colorMap: Map<string, string>;
  avgBpm?: number | null;
  maxBpm?: number | null;
  minBpm?: number | null;
  activeCaloriesKcal?: number | null;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  const { lo, hi, path, line } = useMemo(() => {
    const bpms = points.map((p) => p.bpm);
    const lo = Math.floor((Math.min(...bpms) - 5) / 5) * 5;
    const hi = Math.ceil((Math.max(...bpms) + 5) / 5) * 5;
    const x = (t: number) => PAD_L + (t / totalDuration) * (W - PAD_L - PAD_R);
    const y = (b: number) => H - ((b - lo) / Math.max(1, hi - lo)) * H;
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.bpm).toFixed(1)}`).join(" ");
    const last = points[points.length - 1];
    const first = points[0];
    const path = `${line} L${x(last.t).toFixed(1)} ${H} L${x(first.t).toFixed(1)} ${H} Z`;
    return { lo, hi, path, line };
  }, [points, totalDuration]);

  const x = (t: number) => PAD_L + (t / totalDuration) * (W - PAD_L - PAD_R);
  const y = (b: number) => H - ((b - lo) / Math.max(1, hi - lo)) * H;

  const stepMin = totalDuration > 3000 ? 15 : totalDuration > 1500 ? 10 : 5;
  const ticks: number[] = [];
  for (let m = stepMin; m * 60 < totalDuration; m += stepMin) ticks.push(m * 60);

  function seek(clientX: number) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((clientX - rect.left) / rect.width) * W;
    const t = ((px - PAD_L) / (W - PAD_L - PAD_R)) * totalDuration;
    setCursor(Math.max(0, Math.min(totalDuration, t)));
  }

  const sel = cursor ?? Math.round(totalDuration / 2);
  const window = points.filter((p) => Math.abs(p.t - sel) <= 30);
  const nearest = points.reduce((b, p) => (Math.abs(p.t - sel) < Math.abs(b.t - sel) ? p : b), points[0]);
  const wLo = window.length ? Math.min(...window.map((p) => p.bpm)) : nearest.bpm;
  const wHi = window.length ? Math.max(...window.map((p) => p.bpm)) : nearest.bpm;
  const activeSeg = timeline.find((s) => sel >= s.start_offset_sec && sel <= s.end_offset_sec) ?? null;
  const selColor = activeSeg ? colorMap.get(activeSeg.exercise_name) : undefined;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Heart rate"
      maxWidth="max-w-xl"
      fullScreenMobile
      bodyClassName="px-0 sm:px-0 py-0"
    >
      <div className="px-4 pt-4 pb-2 min-h-[4.5rem]">
        <div className="flex items-center gap-2 text-sm text-ink-muted min-h-6">
          {activeSeg ? (
            <>
              <span
                className="inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-ink/20 px-1 text-xs font-bold text-ink"
                style={{ backgroundColor: `color-mix(in srgb, ${selColor} 20%, transparent)` }}
              >
                {initials(activeSeg.exercise_name)}
              </span>
              <span className="truncate">{activeSeg.exercise_name}</span>
            </>
          ) : (
            <span>Between exercises</span>
          )}
        </div>
        <div className="mt-1 text-xl font-bold text-ink tabular-nums">
          {wLo === wHi ? wLo : `${wLo} – ${wHi}`} bpm{" "}
          <span className="text-sm font-normal text-ink-muted">at minute {Math.floor(sel / 60)}</span>
        </div>
      </div>

      <div className="px-2">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H + 64}`}
          className="w-full touch-none select-none"
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            seek(e.clientX);
          }}
          onPointerMove={(e) => (e.buttons || e.pointerType === "mouse") && seek(e.clientX)}
        >
          {[lo, Math.round((lo + hi) / 2), hi].map((v) => (
            <g key={v}>
              <line x1={PAD_L} x2={W - PAD_R} y1={y(v)} y2={y(v)} stroke="rgba(255,255,255,0.08)" />
              <text x={0} y={Math.max(10, y(v) + 3.5)} fontSize="10" fill="var(--color-ink-faint)">{v}</text>
            </g>
          ))}
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={0} y2={H + 16} stroke="rgba(255,255,255,0.12)" strokeDasharray="3 4" />
              <text x={x(t) + 3} y={H + 58} fontSize="10" fill="var(--color-ink-faint)">{t / 60} min</text>
            </g>
          ))}
          <path d={path} fill="var(--color-danger)" fillOpacity={0.85} />
          <path d={line} fill="none" stroke="var(--color-danger)" strokeWidth="1.2" />

          {/* exercise segment bar */}
          {timeline.map((seg, i) => {
            const x1 = x(seg.start_offset_sec);
            const x2 = x(Math.max(seg.end_offset_sec, seg.start_offset_sec + 20));
            const active = seg === activeSeg;
            return (
              <rect
                key={`${seg.exercise_name}-${i}`}
                x={x1}
                y={H + 8}
                width={Math.max(3, x2 - x1 - 1.5)}
                height={4}
                rx={2}
                fill={active ? "#e5e7eb" : "#4b4b4b"}
              />
            );
          })}
          {timeline.map((seg, i) => {
            const mid = x((seg.start_offset_sec + seg.end_offset_sec) / 2);
            return (
              <g key={`b-${i}`}>
                <circle cx={mid} cy={H + 30} r={10} fill="var(--color-raised)" stroke={colorMap.get(seg.exercise_name)} strokeWidth="1.5" />
                <text x={mid} y={H + 33} textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#fff">
                  {initials(seg.exercise_name)}
                </text>
              </g>
            );
          })}

          {cursor !== null && (
            <g>
              <line x1={x(sel)} x2={x(sel)} y1={0} y2={H} stroke="#fff" strokeWidth="1.5" />
              <circle cx={x(sel)} cy={y(nearest.bpm)} r={4.5} fill="var(--color-danger)" stroke="#fff" strokeWidth="1.5" />
            </g>
          )}
        </svg>
      </div>

      <div className="px-4 pt-2 pb-6">
        <h3 className="text-lg font-bold text-ink mb-3">Summary</h3>
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: "Avg bpm", value: avgBpm ?? "–" },
            {
              label: "Calories",
              value: activeCaloriesKcal ? (
                <span className="inline-flex items-center gap-1">
                  <Flame className="w-4 h-4 text-warning" />
                  {Math.round(activeCaloriesKcal)} kcal
                </span>
              ) : (
                "–"
              ),
            },
            { label: "Min bpm", value: minBpm ?? "–" },
            { label: "Max bpm", value: maxBpm ?? "–" },
          ].map((c) => (
            <div key={c.label} className="rounded-2xl border border-ink/[0.12] p-3.5">
              <div className="text-sm text-ink-soft">{c.label}</div>
              <div className="mt-1 text-xl font-bold text-ink tabular-nums inline-flex items-center gap-1">
                {c.label === "Avg bpm" && <Heart className="w-4 h-4 fill-heart text-heart" />}
                {c.value}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-ink-faint">Workout length {fmt(totalDuration)} · drag across the chart to scrub</p>
      </div>
    </Modal>
  );
}
