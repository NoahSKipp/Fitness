import { useAccentShades } from "../../lib/appearance";
import { cn } from "../ui/primitives";

function ProgressBar({
  label,
  value,
  target,
  unit = "g",
  color,
  compact = false,
}: {
  label: string;
  value: number;
  target: number;
  unit?: string;
  color: string;
  compact?: boolean;
}) {
  const pct = target > 0 ? Math.min(100, (value / target) * 100) : 0;
  const delta = Math.round(target - value);
  const over = target > 0 && value > target;
  return (
    <div className="space-y-1">
      <div className={cn("flex items-baseline justify-between gap-x-2 text-xs", compact && "flex-col gap-y-0.5")}>
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className={cn("font-medium", compact ? "text-[#a39a91] text-xs" : "text-[#ece7e1]")}>
            {label}
          </span>
          {!compact && target > 0 && (
            <span className={cn("text-xs font-mono tabular-nums", over ? "text-[#FB7185]" : "text-[#8a8178]")}>
              {over ? `${Math.abs(delta)}${unit} over` : `${delta}${unit} left`}
            </span>
          )}
        </div>
        <span className="font-mono tabular-nums text-xs whitespace-nowrap shrink-0">
          <span className={over ? "text-[#FB7185] font-semibold" : "text-white font-semibold"}>
            {Math.round(value)}
          </span>
          <span className="text-[#8a8178]">
            /{Math.round(target)}
            {unit}
          </span>
        </span>
      </div>
      <div className={cn("w-full rounded-full bg-white/[0.07] overflow-hidden", compact ? "h-1.5" : "h-2")}>
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${pct}%`,
            backgroundColor: over ? "#F43F5E" : color,
          }}
        />
      </div>
    </div>
  );
}

export function MacroRings({
  totals,
  target,
  burnedKcal = 0,
}: {
  burnedKcal?: number;
  totals: {
    calories_kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    sugar_g: number;
    sodium_mg: number;
  };
  target: {
    calories_kcal: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    fiber_g: number;
    sugar_g: number;
    sodium_mg: number;
  };
}) {
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const ratio = target.calories_kcal > 0 ? totals.calories_kcal / target.calories_kcal : 0;
  const clamped = Math.min(1, Math.max(0, ratio));
  const offset = circumference * (1 - clamped);
  const goal = Math.round(target.calories_kcal);
  const food = Math.round(totals.calories_kcal);
  const remaining = goal - food;
  const accentRing = useAccentShades().accent;
  const isOver = remaining < 0;
  // Status colour: still eating (accent) -> on target (green) -> slightly over (amber) -> over (red)
  const status =
    ratio > 1.15
      ? { ring: "#F43F5E", text: "text-[#FB7185]" }
      : ratio > 1.05
      ? { ring: "#F59E0B", text: "text-[#FBBF24]" }
      : ratio >= 0.9
      ? { ring: "#34D399", text: "text-[#34D399]" }
      : { ring: accentRing, text: "text-white" };
  const ringIsAccent = status.ring === accentRing;

  return (
    <div className="space-y-4 font-nutrition">
      {/* Goal − Food = Remaining strip */}
      <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-1 rounded-xl bg-[#0d0c0a] border border-white/[0.06] px-3 py-2 text-center">
        <div>
          <div className="text-xs text-[#8a8178]">{burnedKcal > 0 ? `Goal (+${Math.round(burnedKcal)} burned)` : "Goal"}</div>
          <div className="font-mono text-sm font-bold text-white tabular-nums">{goal.toLocaleString()}</div>
        </div>
        <span className="text-sm font-mono text-[#4B5563]">−</span>
        <div>
          <div className="text-xs text-[#8a8178]">Food</div>
          <div className="font-mono text-sm font-bold text-accent-soft tabular-nums">{food.toLocaleString()}</div>
        </div>
        <span className="text-sm font-mono text-[#4B5563]">=</span>
        <div>
          <div className="text-xs text-[#8a8178]">
            {isOver ? "Over" : "Remaining"}
          </div>
          <div
            className={cn(
              "font-mono text-sm font-bold tabular-nums",
              ringIsAccent ? "text-white" : status.text
            )}
          >
            {Math.abs(remaining).toLocaleString()}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-6">
        {/* SVG Calorie Ring */}
        <div className="relative w-36 h-36 shrink-0">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 140 140">
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="rgba(255,255,255,0.07)"
              strokeWidth="12"
            />
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke={status.ring}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              className="transition-all duration-500"
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span
              className={cn(
                "font-mono text-2xl font-bold tabular-nums leading-none",
                status.text
              )}
            >
              {Math.abs(remaining).toLocaleString()}
            </span>
            <span className="text-xs text-[#a39a91] mt-1">
              {isOver ? "kcal over" : "kcal left"}
            </span>
            <span className="text-xs font-mono text-[#8a8178] tabular-nums mt-0.5">
              {Math.round(clamped * 100)}% of goal
            </span>
          </div>
        </div>

        {/* Primary Macros */}
        <div className="flex-1 w-full space-y-3">
          <ProgressBar label="Protein" value={totals.protein_g} target={target.protein_g} color="#10B981" />
          <ProgressBar label="Carbs" value={totals.carbs_g} target={target.carbs_g} color="#F59E0B" />
          <ProgressBar label="Fat" value={totals.fat_g} target={target.fat_g} color="#F43F5E" />
        </div>
      </div>

      {/* Micros Row */}
      <div className="grid grid-cols-3 gap-4 pt-3 border-t border-white/[0.06]">
        <ProgressBar label="Fiber" value={totals.fiber_g} target={target.fiber_g} color="#06B6D4" compact />
        <ProgressBar label="Sugar" value={totals.sugar_g} target={target.sugar_g} color="#FBBF24" compact />
        <ProgressBar
          label="Sodium"
          value={totals.sodium_mg}
          target={target.sodium_mg}
          unit="mg"
          color="#a39a91"
          compact
        />
      </div>
    </div>
  );
}
