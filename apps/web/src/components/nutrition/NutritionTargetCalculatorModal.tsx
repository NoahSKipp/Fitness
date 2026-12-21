import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, Flame } from "lucide-react";
import {
  calculateNutritionTargets,
  cmToIn,
  formatWeight,
  inToCm,
  toKg,
  type ActivityLevel,
  type NutritionGoalRate,
  type NutritionGoalType,
} from "@anvil/shared";
import { apiGet, apiPut } from "../../lib/api";
import type { BodyMetric } from "../../lib/types";
import { useAuthStore } from "../../stores/auth-store";
import { Badge, Button, Input, Label, Modal, cn, useToast } from "../ui/primitives";

const ACTIVITY_OPTIONS: Array<{ id: ActivityLevel; label: string; desc: string }> = [
  { id: "sedentary", label: "Sedentary", desc: "Desk job, little exercise" },
  { id: "light", label: "Light", desc: "1–3 workouts / week" },
  { id: "moderate", label: "Moderate", desc: "3–5 workouts / week" },
  { id: "active", label: "Active", desc: "6–7 hard sessions / week" },
  { id: "very_active", label: "Athlete", desc: "Physical job + daily training" },
];

export function NutritionTargetCalculatorModal({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: () => void;
}) {
  const user = useAuthStore((s) => s.user);
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const weightUnit = user?.weight_unit ?? "kg";
  const measUnit = user?.measurement_unit ?? "cm";
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: metricsData } = useQuery({
    queryKey: ["body-metrics"],
    queryFn: () => apiGet<{ metrics: BodyMetric[] }>("/api/v1/metrics/body?limit=2"),
    enabled: open,
  });

  const [sex, setSex] = useState<"male" | "female">("male");
  const [age, setAge] = useState("26");
  const [heightInput, setHeightInput] = useState(measUnit === "in" ? "70" : "178");
  const [weightInput, setWeightInput] = useState(weightUnit === "lb" ? "176" : "80");
  const [activity, setActivity] = useState<ActivityLevel>("moderate");
  const [goal, setGoal] = useState<NutritionGoalType>("maintenance");
  const [rate, setRate] = useState<NutritionGoalRate>("moderate");
  const [proteinPerKg, setProteinPerKg] = useState("2.0");
  const [fatPct, setFatPct] = useState("25");
  const [targetMode, setTargetMode] = useState<"same" | "split">(
    user?.nutrition_target_mode ?? "split"
  );
  const [trainDelta, setTrainDelta] = useState("200");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const p = user?.nutrition_profile;
    setTargetMode(user?.nutrition_target_mode ?? "split");
    if (p) {
      setSex(p.sex);
      setAge(String(p.age));
      setHeightInput(String(measUnit === "in" ? cmToIn(p.height_cm) : Math.round(p.height_cm)));
      setWeightInput(String(formatWeight(p.weight_kg, weightUnit)));
      setActivity(p.activity_level);
      setGoal(p.goal);
      setRate(p.rate);
      setProteinPerKg(String(p.protein_g_per_kg));
      setFatPct(String(p.fat_pct));
      setTrainDelta(String(p.training_day_kcal_delta));
    } else if (metricsData?.metrics?.[0]?.weight_kg) {
      setWeightInput(String(formatWeight(metricsData.metrics[0].weight_kg, weightUnit)));
    }
  }, [open, user, metricsData, weightUnit, measUnit]);

  const heightCm = useMemo(() => {
    const raw = parseFloat(heightInput) || 175;
    return measUnit === "in" ? inToCm(raw) : raw;
  }, [heightInput, measUnit]);

  const weightKg = useMemo(() => {
    const raw = parseFloat(weightInput) || 75;
    return toKg(raw, weightUnit);
  }, [weightInput, weightUnit]);

  const result = useMemo(
    () =>
      calculateNutritionTargets({
        sex,
        age: Math.max(13, Math.min(120, parseInt(age, 10) || 26)),
        height_cm: Math.max(100, Math.min(260, heightCm)),
        weight_kg: Math.max(25, Math.min(350, weightKg)),
        activity_level: activity,
        goal,
        rate,
        protein_g_per_kg: parseFloat(proteinPerKg) || 2.0,
        fat_pct: parseFloat(fatPct) || 25,
        training_day_kcal_delta: Math.max(0, parseInt(trainDelta, 10) || 0),
      }),
    [sex, age, heightCm, weightKg, activity, goal, rate, proteinPerKg, fatPct, trainDelta]
  );

  const handleApply = async () => {
    setSaving(true);
    try {
      await updatePreferences({
        nutrition_target_mode: targetMode,
        nutrition_profile: {
          sex,
          age: Math.max(13, Math.min(120, parseInt(age, 10) || 26)),
          height_cm: Math.round(heightCm * 10) / 10,
          weight_kg: Math.round(weightKg * 10) / 10,
          activity_level: activity,
          goal,
          rate,
          protein_g_per_kg: parseFloat(proteinPerKg) || 2.0,
          fat_pct: parseFloat(fatPct) || 25,
          training_day_kcal_delta: Math.max(0, parseInt(trainDelta, 10) || 0),
        },
      });

      const goalsPayload =
        targetMode === "same"
          ? [
              result.default_goal,
              { ...result.default_goal, day_type: "training" as const },
              { ...result.default_goal, day_type: "rest" as const },
            ]
          : [result.default_goal, result.training_goal, result.rest_goal];

      await apiPut("/api/v1/nutrition/goals", { goals: goalsPayload });
      queryClient.invalidateQueries({ queryKey: ["nutrition"] });
      toast(
        `Saved ${result.default_goal.calories_kcal.toLocaleString()} kcal ${goal.replace("_", " ")} targets!`,
        "success"
      );
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to save nutrition targets", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Auto-Calculate Nutrition Targets"
      description="Mifflin-St Jeor TDEE calculator for Fat Loss, Maintenance, or Muscle Gain."
      maxWidth="max-w-xl"
      fullScreenMobile
    >
      <div className="space-y-4 font-nutrition">
        {/* Target Mode Toggle */}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0B0E14] p-1 border border-white/[0.08]">
          {([
            { id: "same", label: "All Days Same" },
            { id: "split", label: "Training / Rest Split" },
          ] as const).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setTargetMode(m.id)}
              className={cn(
                "py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors",
                targetMode === m.id ? "bg-[#1780EA] text-white" : "text-[#9CA3AF] hover:text-white"
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Body Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <Label>Sex</Label>
            <div className="grid grid-cols-2 gap-1 h-10 bg-[#0B0E14] border border-white/10 rounded-lg p-1">
              {(["male", "female"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSex(s)}
                  className={cn(
                    "rounded text-[11px] font-semibold capitalize cursor-pointer",
                    sex === s ? "bg-[#1780EA] text-white" : "text-[#9CA3AF]"
                  )}
                >
                  {s === "male" ? "M" : "F"}
                </button>
              ))}
            </div>
          </div>
          <div>
            <Label>Age</Label>
            <Input type="number" value={age} onChange={(e) => setAge(e.target.value)} className="font-mono" />
          </div>
          <div>
            <Label>Height ({measUnit})</Label>
            <Input type="number" step="0.5" value={heightInput} onChange={(e) => setHeightInput(e.target.value)} className="font-mono" />
          </div>
          <div>
            <Label>Weight ({weightUnit})</Label>
            <Input type="number" step="0.1" value={weightInput} onChange={(e) => setWeightInput(e.target.value)} className="font-mono" />
          </div>
        </div>

        {/* Activity Level */}
        <div>
          <Label>Activity Level</Label>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
            {ACTIVITY_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setActivity(opt.id)}
                className={cn(
                  "rounded-xl border p-2 text-left cursor-pointer transition-colors",
                  activity === opt.id
                    ? "bg-[#1780EA]/20 border-[#1780EA]/60 text-white"
                    : "bg-[#0B0E14] border-white/[0.08] text-[#9CA3AF] hover:text-white"
                )}
              >
                <div className="text-xs font-semibold leading-tight">{opt.label}</div>
                <div className="text-[9px] text-[#6B7280] mt-0.5 leading-tight">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Goal & Rate */}
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <Label>Goal</Label>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0B0E14] p-1 border border-white/[0.08]">
              {([
                { id: "fat_loss", label: "Fat Loss" },
                { id: "maintenance", label: "Maintain" },
                { id: "muscle_gain", label: "Gain" },
              ] as const).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setGoal(g.id)}
                  className={cn(
                    "py-2 text-xs font-semibold rounded-lg cursor-pointer transition-colors",
                    goal === g.id ? "bg-[#1780EA] text-white" : "text-[#9CA3AF]"
                  )}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>

          {goal !== "maintenance" && (
            <div>
              <Label>Pace</Label>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0B0E14] p-1 border border-white/[0.08]">
                {(["mild", "moderate", "aggressive"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRate(r)}
                    className={cn(
                      "py-2 text-xs font-semibold capitalize rounded-lg cursor-pointer",
                      rate === r ? "bg-[#10B981] text-[#041A12]" : "text-[#9CA3AF]"
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Macro Ratio Controls */}
        <div className="grid sm:grid-cols-2 gap-3 rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3.5">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-[#9CA3AF]">Protein</span>
              <span className="font-mono text-[#34D399] font-semibold">{proteinPerKg} g/kg</span>
            </div>
            <input
              type="range"
              min="1.2"
              max="2.6"
              step="0.1"
              value={proteinPerKg}
              onChange={(e) => setProteinPerKg(e.target.value)}
              className="w-full accent-[#10B981]"
            />
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-[#9CA3AF]">Fat Share</span>
              <span className="font-mono text-[#FB7185] font-semibold">{fatPct}% kcal</span>
            </div>
            <input
              type="range"
              min="15"
              max="40"
              step="1"
              value={fatPct}
              onChange={(e) => setFatPct(e.target.value)}
              className="w-full accent-[#F43F5E]"
            />
          </div>
          {targetMode === "split" && (
            <div className="sm:col-span-2 pt-1 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <span className="text-xs text-[#9CA3AF]">Training Day Boost (+kcal)</span>
              <Input
                type="number"
                step="50"
                min="0"
                max="800"
                value={trainDelta}
                onChange={(e) => setTrainDelta(e.target.value)}
                className="w-24 h-8 font-mono text-xs text-center"
              />
            </div>
          )}
        </div>

        {/* Live Result Preview */}
        <div className="rounded-2xl bg-[#0B0E14] border border-[#1780EA]/35 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF]">
              <Flame className="w-3.5 h-3.5 text-[#F59E0B]" />
              BMR <strong className="font-mono text-white">{result.bmr}</strong> · TDEE{" "}
              <strong className="font-mono text-white">{result.tdee}</strong> kcal
            </div>
            <Badge tone="blue">
              <Calculator className="w-3 h-3" /> {result.default_goal.calories_kcal} kcal / day
            </Badge>
          </div>

          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-white/[0.06]">
            <div className="bg-[#10B981]" style={{ width: `${result.macro_pct.protein}%` }} />
            <div className="bg-[#F59E0B]" style={{ width: `${result.macro_pct.carbs}%` }} />
            <div className="bg-[#F43F5E]" style={{ width: `${result.macro_pct.fat}%` }} />
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-[#121721] p-2.5 border border-white/[0.06]">
              <div className="text-[10px] text-[#34D399] font-semibold uppercase">
                Protein ({result.macro_pct.protein}%)
              </div>
              <div className="font-mono text-base font-bold text-white tabular-nums">
                {result.default_goal.protein_g}g
              </div>
            </div>
            <div className="rounded-xl bg-[#121721] p-2.5 border border-white/[0.06]">
              <div className="text-[10px] text-[#FBBF24] font-semibold uppercase">
                Carbs ({result.macro_pct.carbs}%)
              </div>
              <div className="font-mono text-base font-bold text-white tabular-nums">
                {result.default_goal.carbs_g}g
              </div>
            </div>
            <div className="rounded-xl bg-[#121721] p-2.5 border border-white/[0.06]">
              <div className="text-[10px] text-[#FB7185] font-semibold uppercase">
                Fat ({result.macro_pct.fat}%)
              </div>
              <div className="font-mono text-base font-bold text-white tabular-nums">
                {result.default_goal.fat_g}g
              </div>
            </div>
          </div>

          {targetMode === "split" && (
            <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
              <div className="rounded-lg bg-[#1780EA]/10 border border-[#1780EA]/25 px-3 py-2 flex justify-between">
                <span className="text-[#93C5FD] font-semibold">Training Day</span>
                <span className="font-mono text-white font-bold">
                  {result.training_goal.calories_kcal} kcal
                </span>
              </div>
              <div className="rounded-lg bg-[#10B981]/10 border border-[#10B981]/25 px-3 py-2 flex justify-between">
                <span className="text-[#6EE7B7] font-semibold">Rest Day</span>
                <span className="font-mono text-white font-bold">
                  {result.rest_goal.calories_kcal} kcal
                </span>
              </div>
            </div>
          )}

          <div className="text-[11px] text-[#6B7280] text-center">
            Auto-set fiber {result.default_goal.fiber_g}g · sugar {result.default_goal.sugar_g}g · water{" "}
            {(result.default_goal.water_ml / 1000).toFixed(1)}L
          </div>
        </div>

        <Button className="w-full" size="lg" disabled={saving} onClick={() => void handleApply()}>
          {saving ? "Saving Targets..." : "Apply & Save Targets"}
        </Button>
      </div>
    </Modal>
  );
}
