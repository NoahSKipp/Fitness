import { Circle, Minus, Monitor, Moon, Sun } from "lucide-react";
import { ACCENT_PRESETS, DEFAULT_ACCENT, setAppearance, useAppearance, type CalorieDisplay, type ThemeMode } from "../../lib/appearance";
import { Card, cn } from "../ui/primitives";

const MODES: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
  { id: "system", label: "System", icon: Monitor },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "light", label: "Light", icon: Sun },
];

const CALORIES: Array<{ id: CalorieDisplay; label: string; icon: typeof Sun }> = [
  { id: "bar", label: "Bar", icon: Minus },
  { id: "ring", label: "Circle", icon: Circle },
];

export function AppearanceCard() {
  const a = useAppearance();
  const isPreset = ACCENT_PRESETS.some((p) => p.color === a.accent);
  return (
    <Card className="p-5 space-y-5">
      <div>
        <h3 className="text-base font-semibold text-ink">Appearance</h3>
        <p className="text-xs text-ink-muted mt-0.5">These choices are saved on this device.</p>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-ink-muted">Theme</div>
        <div className="grid grid-cols-3 gap-2">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setAppearance({ mode: id })}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 text-xs font-semibold cursor-pointer transition-colors",
                a.mode === id
                  ? "border-ink/40 bg-ink/10 text-ink"
                  : "border-ink/[0.08] bg-ink/[0.04] text-ink-muted hover:text-ink"
              )}
            >
              <Icon className="w-4.5 h-4.5" />
              {label}
            </button>
          ))}
        </div>
        {a.mode === "system" && (
          <p className="text-xs text-ink-faint">Follows your phone's light or dark setting automatically.</p>
        )}
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-ink-muted">Accent color</div>
        <div className="flex flex-wrap gap-2.5">
          {ACCENT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-label={p.label}
              title={p.label}
              onClick={() => setAppearance({ accent: p.color })}
              className={cn(
                "w-9 h-9 rounded-full border-2 cursor-pointer transition-transform active:scale-90",
                a.accent === p.color ? "border-ink scale-110" : "border-transparent"
              )}
              style={{ backgroundColor: p.color }}
            />
          ))}
          <label
            title="Custom color"
            className={cn(
              "relative w-9 h-9 rounded-full border-2 cursor-pointer overflow-hidden flex items-center justify-center text-xs font-bold text-ink",
              !isPreset ? "border-ink scale-110" : "border-ink/20"
            )}
            style={{
              background: isPreset
                ? "conic-gradient(#f87171,#fbbf24,#34d399,#38bdf8,#a78bfa,#f472b6,#f87171)"
                : a.accent,
            }}
          >
            <input
              type="color"
              value={a.accent}
              onChange={(e) => setAppearance({ accent: e.target.value })}
              className="absolute inset-0 opacity-0 cursor-pointer"
              aria-label="Custom accent color"
            />
          </label>
        </div>
        {a.accent !== DEFAULT_ACCENT && (
          <button
            type="button"
            onClick={() => setAppearance({ accent: DEFAULT_ACCENT })}
            className="text-xs text-ink-muted hover:text-ink cursor-pointer underline"
          >
            Reset to default
          </button>
        )}
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-ink-muted">Calorie tracker</div>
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
      </div>
    </Card>
  );
}
