import { useQuery } from "@tanstack/react-query";
import { Award, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EQUIPMENT_LABELS, MUSCLE_GROUP_LABELS, formatWeight } from "@ironspark/shared";
import { apiGet } from "../../lib/api";
import type { Exercise } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Badge, Modal } from "../ui/primitives";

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

export function ExerciseDetailModal({
  exerciseId,
  onClose,
}: {
  exerciseId: string | null;
  onClose: () => void;
}) {
  const unit = useAuthStore((s) => s.user?.weight_unit ?? "kg");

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
        <div className="space-y-5">
          {ex.instructions && (
            <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3.5 text-xs text-[#D1D5DB] leading-relaxed">
              {ex.instructions}
            </div>
          )}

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
                  className="rounded-xl bg-[#1A2230]/70 border border-white/[0.07] p-3"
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
          <div className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-white mb-3">
              <TrendingUp className="w-4 h-4 text-[#3B82F6]" />
              Estimated 1RM Progression ({unit})
            </div>
            {chartData.length < 1 ? (
              <div className="h-44 flex items-center justify-center text-xs text-[#6B7280]">
                Log workouts containing this lift to see your progression curve.
              </div>
            ) : (
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" stroke="#6B7280" fontSize={11} />
                    <YAxis stroke="#6B7280" fontSize={11} domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#121721",
                        border: "1px solid rgba(255,255,255,0.12)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="epley"
                      name="Epley 1RM"
                      stroke="#3B82F6"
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

          {/* History Sessions */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-[#9CA3AF] uppercase tracking-wider">
              Session History
            </h4>
            {(history?.sessions ?? []).length === 0 ? (
              <div className="text-xs text-[#6B7280]">No completed sessions yet.</div>
            ) : (
              history?.sessions.map((s) => (
                <div
                  key={s.workout_id}
                  className="rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3.5"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <div className="text-sm font-semibold text-white">{s.workout_title}</div>
                      <div className="text-[11px] text-[#6B7280]">
                        {new Date(s.performed_at).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {s.prs.length > 0 && <Badge tone="emerald">{s.prs.length} PR</Badge>}
                      <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                        {formatWeight(s.session_volume_kg, unit)} {unit} vol
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {s.sets.map((st) => (
                      <div
                        key={st.id}
                        className="rounded-lg bg-[#121721] px-2.5 py-1.5 text-xs font-mono tabular-nums flex items-center justify-between"
                      >
                        <span className="text-[#6B7280]">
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
        </div>
      )}
    </Modal>
  );
}
