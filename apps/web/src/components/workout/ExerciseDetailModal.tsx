import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  EQUIPMENT_LABELS,
  MUSCLE_GROUP_LABELS,
  formatWeight,
} from "@anvil/shared";
import { ApiError, apiGet } from "../../lib/api";
import { resolveExerciseMedia } from "../../lib/exercise-media";
import type { Exercise } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Modal, cn } from "../ui/primitives";
import { ExerciseDemoPlayer } from "./ExerciseMedia";
import { MuscleMap } from "./MuscleMap";

interface ExerciseHistoryResponse {
  exercise: Exercise;
  sessions: Array<{
    workout_id: string;
    workout_title: string;
    performed_at: string;
    best_weight_kg: number;
    best_epley_1rm_kg: number;
    best_brzycki_1rm_kg: number;
    session_volume_kg: number;
    prs: Array<{ id: string; record_type: string; value: number }>;
    sets: Array<{
      id: string;
      set_index: number;
      set_type: string;
      weight_kg: number | null;
      reps: number | null;
      distance_km: number | null;
      duration_seconds: number | null;
      rpe: number | null;
      is_completed: boolean;
    }>;
  }>;
  progression: Array<{
    date: string;
    best_weight_kg: number;
    epley_1rm_kg: number;
    brzycki_1rm_kg: number;
    session_volume_kg: number;
  }>;
}

type DetailTab = "summary" | "history" | "howto";
type ChartMetric = "weight" | "epley" | "volume";

function splitInstructions(text: string): string[] {
  const byLine = text
    .split(/\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (byLine.length > 1) return byLine;
  const bySentence = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return bySentence.length > 1 ? bySentence : [text];
}

export function ExerciseDetailModal({
  exerciseId,
  onClose,
}: {
  exerciseId: string | null;
  onClose: () => void;
}) {
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");
  const [tab, setTab] = useState<DetailTab>("summary")
  const [metric, setMetric] = useState<ChartMetric>("weight");

  useEffect(() => {
    setTab("summary");
  }, [exerciseId]);

  const { data: detail, error } = useQuery({
    queryKey: ["exercise-detail", exerciseId],
    queryFn: () =>
      apiGet<{
        exercise: Exercise;
        personal_records: Record<string, { value: number; achieved_at: string }>;
      }>(`/api/v1/exercises/${exerciseId}`),
    enabled: Boolean(exerciseId),
  });

  const { data: history } = useQuery({
    queryKey: ["exercise-history", exerciseId],
    queryFn: () => apiGet<ExerciseHistoryResponse>(`/api/v1/exercises/${exerciseId}/history?limit=200`),
    enabled: Boolean(exerciseId),
  });

  const ex = detail?.exercise ?? history?.exercise;
  const prs = detail?.personal_records ?? {};
  const chartData = (history?.progression ?? []).map((p) => ({
    date: p.date.slice(5),
    epley: formatWeight(p.epley_1rm_kg, unit),
    brzycki: formatWeight(p.brzycki_1rm_kg, unit),
    weight: formatWeight(p.best_weight_kg, unit),
    volume: Math.round(formatWeight(p.session_volume_kg, unit)),
  }));

  const resolvedMedia = ex ? resolveExerciseMedia(ex.name, ex.image_urls, ex.slug) : [];
  const hasPhotos = resolvedMedia.length > 0;
  const steps = ex?.instructions ? splitInstructions(ex.instructions) : [];
  const secondary = ex ? (ex.secondary_muscles ?? []).filter((m) => m !== ex.primary_muscle) : [];

  const METRICS: Array<{ id: ChartMetric; label: string; unitLabel: string }> = [
    { id: "weight", label: "Heaviest weight", unitLabel: unit },
    { id: "epley", label: "One-rep max", unitLabel: unit },
    { id: "volume", label: "Session volume", unitLabel: unit },
  ];
  const sessions = history?.sessions ?? [];
  const workSets = sessions.flatMap((s) =>
    s.sets.filter((st) => st.is_completed && st.set_type !== "warmup")
  );
  const totalReps = workSets.reduce((a, st) => a + (st.reps ?? 0), 0);
  const totalVolume = sessions.reduce((a, s) => a + s.session_volume_kg, 0);
  const repSets = workSets.filter((st) => st.reps);
  const STATS: Array<{ label: string; value: string }> = [
    { label: "Sessions", value: String(sessions.length) },
    { label: "Total sets", value: String(workSets.length) },
    { label: "Total reps", value: totalReps.toLocaleString() },
    { label: `Total volume (${unit})`, value: Math.round(formatWeight(totalVolume, unit)).toLocaleString() },
    {
      label: "Avg reps / set",
      value: repSets.length ? (totalReps / repSets.length).toFixed(1) : "–",
    },
    {
      label: "Last performed",
      value: sessions[0] ? new Date(sessions[0].performed_at).toLocaleDateString() : "–",
    },
  ];
  const PR_ROWS = [
    { key: "heaviest_weight", label: "Heaviest weight" },
    { key: "best_1rm", label: "Best 1RM" },
    { key: "best_set_volume", label: "Best set volume" },
    { key: "best_session_volume", label: "Best session volume" },
  ];

  return (
    <Modal
      open={Boolean(exerciseId)}
      onOpenChange={(o) => !o && onClose()}
      title={ex?.name ?? "Exercise"}
      maxWidth="max-w-2xl"
      fullScreenMobile
    >
      {!ex && error && (
        <p className="py-10 text-center text-sm text-ink-muted">
          {error instanceof ApiError && error.status === 404
            ? "This is someone else's custom exercise, so it has no page in your library."
            : "Could not load this exercise. Check your connection and try again."}
        </p>
      )}
      {ex && (
        <div className="space-y-5">
          {/* Plain text tabs with an underline */}
          <div className="flex border-b border-ink/[0.08] -mx-1" role="tablist">
            {([
              { id: "summary", label: "Summary" },
              { id: "history", label: "History" },
              { id: "howto", label: "How-To" },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "relative flex-1 py-3 text-sm font-semibold transition-colors cursor-pointer",
                  tab === t.id ? "text-ink" : "text-ink-faint hover:text-ink"
                )}
              >
                {t.label}
                {tab === t.id && (
                  <span className="absolute inset-x-4 -bottom-px h-0.5 rounded-full bg-ink" />
                )}
              </button>
            ))}
          </div>

          {tab === "summary" && (
            <div className="space-y-5 min-w-0">
              <ExerciseDemoPlayer
                name={ex.name}
                slug={ex.slug}
                imageUrls={resolvedMedia}
                primaryMuscle={ex.primary_muscle}
                secondaryMuscles={ex.secondary_muscles ?? []}
              />

              <div className="space-y-1">
                <p className="text-sm text-ink-muted">
                  <span className="text-ink-faint">Primary: </span>
                  {MUSCLE_GROUP_LABELS[ex.primary_muscle]}
                </p>
                {secondary.length > 0 && (
                  <p className="text-sm text-ink-muted">
                    <span className="text-ink-faint">Secondary: </span>
                    {secondary.map((m) => MUSCLE_GROUP_LABELS[m]).join(", ")}
                  </p>
                )}
                <p className="text-sm text-ink-muted">
                  <span className="text-ink-faint">Equipment: </span>
                  {EQUIPMENT_LABELS[ex.equipment]}
                  {ex.is_custom ? " · Custom exercise" : ""}
                </p>
              </div>

              <div className="rounded-2xl bg-surface p-4">
                {chartData.length < 1 ? (
                  <div className="h-40 flex items-center justify-center text-sm text-ink-faint">
                    No data yet
                  </div>
                ) : (
                  <div className="h-48">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="date" stroke="var(--color-ink-faint)" fontSize={11} />
                        <YAxis stroke="var(--color-ink-faint)" fontSize={11} domain={["auto", "auto"]} width={40} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "var(--color-surface)",
                            border: "1px solid rgba(255,255,255,0.12)",
                            borderRadius: "8px",
                            fontSize: "12px",
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey={metric}
                          name={METRICS.find((m) => m.id === metric)?.label}
                          stroke="var(--color-accent)"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
              <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
                {METRICS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMetric(m.id)}
                    className={cn(
                      "shrink-0 rounded-full px-4 py-2 text-sm font-semibold cursor-pointer transition-colors",
                      metric === m.id
                        ? "bg-primary text-on-primary"
                        : "bg-ink/[0.06] text-ink-muted hover:text-ink"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {sessions.length > 0 && (
                <div>
                  <h3 className="text-lg font-bold text-ink mb-2">Stats</h3>
                  <div className="grid grid-cols-3 gap-2">
                    {STATS.map((st) => (
                      <div key={st.label} className="rounded-xl bg-surface px-3 py-3">
                        <div className="text-base font-bold text-ink tabular-nums truncate">{st.value}</div>
                        <div className="text-xs text-ink-faint mt-0.5">{st.label}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-lg font-bold text-ink mb-2">Personal records</h3>
                <div className="rounded-2xl bg-surface divide-y divide-ink/[0.07]">
                  {PR_ROWS.map((row) => {
                    const rec = prs[row.key];
                    return (
                      <div key={row.key} className="flex items-center justify-between px-4 py-3.5">
                        <span className="text-sm text-ink">{row.label}</span>
                        <span className="text-sm font-semibold text-ink tabular-nums">
                          {rec ? `${formatWeight(rec.value, unit)} ${unit}` : "–"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === "history" && (
            <div className="space-y-4">
              {(history?.sessions ?? []).length === 0 ? (
                <div className="py-12 text-center text-sm text-ink-faint">
                  No completed sessions for this exercise yet.
                </div>
              ) : (
                history?.sessions.map((s) => (
                  <div key={s.workout_id} className="rounded-2xl bg-surface p-4">
                    <div className="flex items-baseline justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <div className="text-base font-semibold text-ink truncate">{s.workout_title}</div>
                        <div className="text-sm text-ink-faint">
                          {new Date(s.performed_at).toLocaleDateString()}
                        </div>
                      </div>
                      {s.prs.length > 0 && (
                        <span className="text-sm font-semibold text-warning shrink-0">
                          {s.prs.length} PR{s.prs.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    <ol className="divide-y divide-ink/[0.06]">
                      {s.sets.map((st, i) => (
                        <li key={st.id} className="flex items-center justify-between py-2 text-sm">
                          <span className="text-ink-faint w-12">
                            {st.set_type === "warmup"
                              ? "Warm-up"
                              : st.set_type === "failure"
                              ? "Failure"
                              : st.set_type === "dropset"
                              ? "Drop"
                              : i + 1}
                          </span>
                          <span className="text-ink font-medium tabular-nums">
                            {st.distance_km !== null
                              ? `${st.distance_km} km${st.duration_seconds ? ` · ${Math.round(st.duration_seconds / 60)} min` : ""}`
                              : `${st.weight_kg !== null ? `${formatWeight(st.weight_kg, unit)} ${unit} × ` : ""}${
                                  st.reps ?? (st.duration_seconds ? `${st.duration_seconds}s` : "–")
                                }`}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "howto" && (
            <div className="space-y-5">
              {hasPhotos && (
                <MuscleMap
                  primaryMuscle={ex.primary_muscle}
                  secondaryMuscles={ex.secondary_muscles ?? []}
                />
              )}
              {steps.length > 0 ? (
                <ol className="space-y-3">
                  {steps.map((step, i) => (
                    <li key={i} className="flex gap-3 text-sm text-ink-soft leading-relaxed">
                      <span className="text-ink-faint font-semibold w-5 shrink-0">{i + 1}.</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-ink-faint">No instructions for this exercise yet.</p>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
