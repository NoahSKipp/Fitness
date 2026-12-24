import { useAppearance } from "../../lib/appearance";
import { cn } from "../ui/primitives";

const RING_R = 58;
const RING_C = 2 * Math.PI * RING_R;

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
          <span className={cn("font-medium", compact ? "text-ink-muted text-xs" : "text-ink-soft")}>
            {label}
          </span>
          {!compact && target > 0 && (
            <span className={cn("text-xs font-mono tabular-nums", over ? "text-danger" : "text-ink-faint")}>
              {over ? `${Math.abs(delta)}${unit} over` : `${delta}${unit} left`}
            </span>
          )}
        </div>
        <span className="font-mono tabular-nums text-xs whitespace-nowrap shrink-0">
          <span className={over ? "text-danger font-semibold" : "text-ink font-semibold"}>
            {Math.round(value)}
          </span>
          <span className="text-ink-faint">
            /{Math.round(target)}
            {unit}
          </span>
        </span>
      </div>
      <div className={cn("w-full rounded-sm bg-ink/[0.07] overflow-hidden", compact ? "h-1.5" : "h-2")}>
        <div
          className="h-full transition-[width] duration-300"
          style={{
            width: `${pct}%`,
            backgroundColor: over ? "var(--color-danger)" : color,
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
  const ratio = target.calories_kcal > 0 ? totals.calories_kcal / target.calories_kcal : 0;
  const goal = Math.round(target.calories_kcal);
  const food = Math.round(totals.calories_kcal);
  const remaining = goal - food;
  const ring = useAppearance().calories === "ring";
  const filled = Math.min(1, Math.max(0, ratio));
  // Still eating (accent), on target, slightly over, over
  const status =
    ratio > 1.15
      ? { fill: "var(--color-danger)", text: "text-danger" }
      : ratio > 1.05
      ? { fill: "var(--color-warning)", text: "text-warning" }
      : ratio >= 0.9
      ? { fill: "var(--color-success)", text: "text-success" }
      : { fill: "var(--color-accent)", text: "text-ink" };

  const eatenOfGoal = (
    <div className="mt-1.5 flex justify-between gap-3 text-xs text-ink-muted tabular-nums">
      <span>{food.toLocaleString()} eaten</span>
      <span>
        {goal.toLocaleString()} goal{burnedKcal > 0 ? ` (${Math.round(burnedKcal)} burned)` : ""}
      </span>
    </div>
  );

  return (
    <div className="space-y-5 font-nutrition">
      {ring ? (
        <div>
          <div className="relative mx-auto h-40 w-40">
            <svg className="h-full w-full -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
              <circle cx="70" cy="70" r={RING_R} fill="none" stroke="var(--color-well)" strokeWidth="13" />
              {/* A zero-length dash still paints a hairline, so draw nothing until something is eaten */}
              {filled > 0 && (
                <circle
                  cx="70"
                  cy="70"
                  r={RING_R}
                  fill="none"
                  stroke={status.fill}
                  strokeWidth="13"
                  strokeDasharray={RING_C}
                  strokeDashoffset={RING_C * (1 - filled)}
                  className="transition-[stroke-dashoffset] duration-300"
                />
              )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={cn("font-stat text-4xl font-bold leading-none", status.text)}>
                {Math.abs(remaining).toLocaleString()}
              </span>
              <span className="mt-1 text-xs text-ink-muted">{remaining < 0 ? "kcal over" : "kcal left"}</span>
            </div>
          </div>
          {eatenOfGoal}
        </div>
      ) : (
        <div>
          <div className="flex items-baseline gap-2">
            <span className={cn("font-stat text-5xl font-bold leading-none", status.text)}>
              {Math.abs(remaining).toLocaleString()}
            </span>
            <span className="text-sm text-ink-muted">{remaining < 0 ? "kcal over" : "kcal left"}</span>
          </div>
          <div className="mt-3 h-5 w-full rounded-md bg-well overflow-hidden">
            <div
              className="h-full transition-[width] duration-300"
              style={{ width: `${filled * 100}%`, backgroundColor: status.fill }}
            />
          </div>
          {eatenOfGoal}
        </div>
      )}

      <div className="space-y-3">
          <ProgressBar label="Protein" value={totals.protein_g} target={target.protein_g} color="var(--color-protein)" />
          <ProgressBar label="Carbs" value={totals.carbs_g} target={target.carbs_g} color="var(--color-carbs)" />
          <ProgressBar label="Fat" value={totals.fat_g} target={target.fat_g} color="var(--color-fat)" />
        </div>

      {/* Micros Row */}
      <div className="grid grid-cols-3 gap-4 pt-3 border-t border-ink/[0.06]">
        <ProgressBar label="Fiber" value={totals.fiber_g} target={target.fiber_g} color="var(--color-ink-muted)" compact />
        <ProgressBar label="Sugar" value={totals.sugar_g} target={target.sugar_g} color="var(--color-ink-muted)" compact />
        <ProgressBar
          label="Sodium"
          value={totals.sodium_mg}
          target={target.sodium_mg}
          unit="mg"
          color="var(--color-ink-muted)"
          compact
        />
      </div>
    </div>
  );
}
