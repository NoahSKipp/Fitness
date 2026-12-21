import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, BookOpen, History, TrendingUp } from "lucide-react";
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
  resolveExerciseMediaUrls,
} from "@anvil/shared";
import { apiGet } from "../../lib/api";
import type { Exercise } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Badge, Modal, cn } from "../ui/primitives";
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

type DetailTab = "howto" | "history" | "charts";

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
  const [tab, setTab] = useState<DetailTab>("howto");

  useEffect(() => {
    setTab("howto");
  }, [exerciseId]);

  const { data: detail } = useQuery({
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
    queryFn: () => apiGet<ExerciseHistoryResponse>(`/api/v1/exercises/${exerciseId}/history?limit=40`),
    enabled: Boolean(exerciseId),
  });

  const ex = detail?.exercise ?? history?.exercise;
  const prs = detail?.personal_records ?? {};
  const chartData = (history?.progression ?? []).map((p) => ({
    date: p.date.slice(5),
    epley: formatWeight(p.epley_1rm_kg, unit),
    brzycki: formatWeight(p.brzycki_1rm_kg, unit),
    weight: formatWeight(p.best_weight_kg, unit),
  }));

  const resolvedMedia = ex ? resolveExerciseMediaUrls(ex.name, ex.image_urls, ex.slug) : [];
  const hasPhotos = resolvedMedia.length > 0;
  const steps = ex?.instructions ? splitInstructions(ex.instructions) : [];

  return (
    <Modal
      open={Boolean(exerciseId)}
      onOpenChange={(o) => !o && onClose()}
      title={ex?.name ?? "Exercise Details"}
      description={
        ex
          ? `${MUSCLE_GROUP_LABELS[ex.primary_muscle]} · ${EQUIPMENT_LABELS[ex.equipment]} · ${ex.tracking_type.replace(/_/g, " ")}`
          : undefined
      }
      maxWidth="max-w-2xl"
      fullScreenMobile
    >
      {ex && (
        <div className="space-y-4">
          {/* Hevy-style 3-tab bar */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0C0C0E] border border-white/[0.06]">
            {([
              { id: "howto", label: "How-To", icon: BookOpen },
              { id: "history", label: "History", icon: History },
              { id: "charts", label: "Charts & PRs", icon: TrendingUp },
            ] as const).map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-semibold transition-colors cursor-pointer",
                    active
                      ? "bg-[#0085FF] text-white shadow-sm"
                      : "text-[#9CA3AF] hover:text-white hover:bg-white/[0.04]"
                  )}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>

          {tab === "howto" && (
            <div className="space-y-4">
              <ExerciseDemoPlayer
                name={ex.name}
                slug={ex.slug}
                imageUrls={resolvedMedia}
                primaryMuscle={ex.primary_muscle}
                secondaryMuscles={ex.secondary_muscles ?? []}
              />

              <div className="flex flex-wrap gap-1.5">
                <Badge tone="blue">{MUSCLE_GROUP_LABELS[ex.primary_muscle]}</Badge>
                {(ex.secondary_muscles ?? [])
                  .filter((m) => m !== ex.primary_muscle)
                  .map((m) => (
                    <Badge key={m} tone="neutral">
                      {MUSCLE_GROUP_LABELS[m]}
                    </Badge>
                  ))}
                <Badge tone="cyan">{EQUIPMENT_LABELS[ex.equipment]}</Badge>
                {ex.is_custom && <Badge tone="amber">Custom</Badge>}
              </div>

              {hasPhotos && (
                <div>
                  <h4 className="text-[11px] font-semibold text-[#9CA3AF] uppercase tracking-wider mb-2">
                    Target Muscles
                  </h4>
                  <MuscleMap
                    primaryMuscle={ex.primary_muscle}
                    secondaryMuscles={ex.secondary_muscles ?? []}
                  />
                </div>
              )}

              {steps.length > 0 && (
                <div className="rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-4 space-y-2.5">
                  <h4 className="text-[11px] font-semibold text-[#9CA3AF] uppercase tracking-wider">
                    Instructions
                  </h4>
                  <ol className="space-y-2">
                    {steps.map((step, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-xs text-[#D1D5DB] leading-relaxed">
                        <span className="w-5 h-5 rounded-full bg-[#0085FF]/20 text-[#60A5FA] font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                          {i + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}

          {tab === "history" && (
            <div className="space-y-2.5">
              {(history?.sessions ?? []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#0C0C0E] py-10 text-center text-xs text-[#6B7280]">
                  No completed sessions logged for this exercise yet.
                </div>
              ) : (
                history?.sessions.map((s) => (
                  <div
                    key={s.workout_id}
                    className="rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {s.workout_title}
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          {new Date(s.performed_at).toLocaleDateString()}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {s.prs.length > 0 && <Badge tone="emerald">{s.prs.length} PR</Badge>}
                        <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                          {formatWeight(s.session_volume_kg, unit)} {unit}
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {s.sets.map((st) => (
                        <div
                          key={st.id}
                          className="rounded-lg bg-[#161618] px-2.5 py-1.5 text-xs font-mono tabular-nums flex items-center justify-between"
                        >
                          <span
                            className={cn(
                              "font-bold",
                              st.set_type === "warmup"
                                ? "text-[#F59E0B]"
                                : st.set_type === "failure"
                                ? "text-[#F43F5E]"
                                : st.set_type === "dropset"
                                ? "text-[#06B6D4]"
                                : "text-[#6B7280]"
                            )}
                          >
                            {st.set_type === "warmup"
                              ? "W"
                              : st.set_type === "failure"
                              ? "F"
                              : st.set_type === "dropset"
                              ? "D"
                              : st.set_index + 1}
                          </span>
                          <span className="text-[#E5E7EB]">
                            {st.distance_km !== null
                              ? `${st.distance_km}km${st.duration_seconds ? `/${Math.round(st.duration_seconds / 60)}m` : ""}`
                              : `${st.weight_kg !== null ? `${formatWeight(st.weight_kg, unit)}×` : ""}${
                                  st.reps ?? (st.duration_seconds ? `${st.duration_seconds}s` : "—")
                                }`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "charts" && (
            <div className="space-y-4">
              {/* PR KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {[
                  { key: "heaviest_weight", label: "Heaviest" },
                  { key: "best_1rm", label: "Best 1RM" },
                  { key: "best_set_volume", label: "Best Set Vol" },
                  { key: "best_session_volume", label: "Session Vol" },
                ].map((item) => {
                  const rec = prs[item.key];
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl bg-[#1C1C1E]/70 border border-white/[0.07] p-3"
                    >
                      <div className="flex items-center gap-1 text-[10px] font-medium text-[#9CA3AF] uppercase">
                        <Award className="w-3 h-3 text-[#10B981]" />
                        {item.label}
                      </div>
                      <div className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                        {rec ? `${formatWeight(rec.value, unit)} ${unit}` : "—"}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 1RM Progression Chart */}
              <div className="rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-white mb-3">
                  <TrendingUp className="w-4 h-4 text-[#0085FF]" />
                  Estimated 1RM Progression ({unit})
                </div>
                {chartData.length < 1 ? (
                  <div className="h-44 flex items-center justify-center text-xs text-[#6B7280] text-center px-4">
                    Log workouts containing this lift to see your progression curve.
                  </div>
                ) : (
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="date" stroke="#6B7280" fontSize={11} />
                        <YAxis stroke="#6B7280" fontSize={11} domain={["auto", "auto"]} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#161618",
                            border: "1px solid rgba(255,255,255,0.12)",
                            borderRadius: "8px",
                            fontSize: "12px",
                          }}
                        />
                        <Line
                          type="monotone"
                          dataKey="epley"
                          name="Epley 1RM"
                          stroke="#0085FF"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="weight"
                          name="Heaviest Weight"
                          stroke="#10B981"
                          strokeWidth={2}
                          dot={{ r: 3 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
