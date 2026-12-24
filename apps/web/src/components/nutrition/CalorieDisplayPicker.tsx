import { Circle, Minus } from "lucide-react";
import { setAppearance, useAppearance, type CalorieDisplay } from "../../lib/appearance";
import { cn } from "../ui/primitives";

const CALORIES: Array<{ id: CalorieDisplay; label: string; icon: typeof Circle }> = [
  { id: "bar", label: "Bar", icon: Minus },
  { id: "ring", label: "Circle", icon: Circle },
];

/** Bar or circle for the calorie tracker; used in Settings and in Customize Nutrition. */
export function CalorieDisplayPicker() {
  const a = useAppearance();
  return (
    <div className="grid grid-cols-2 gap-2">
      {CALORIES.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={a.calories === id}
          onClick={() => setAppearance({ calories: id })}
          className={cn(
            "flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold cursor-pointer transition-colors",
            a.calories === id
              ? "border-ink/40 bg-ink/10 text-ink"
              : "border-ink/[0.08] bg-ink/[0.04] text-ink-muted hover:text-ink"
          )}
        >
          <Icon className="w-4 h-4" strokeWidth={3} />
          {label}
        </button>
      ))}
    </div>
  );
}
