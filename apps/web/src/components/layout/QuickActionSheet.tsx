import {
  Activity,
  ChevronRight,
  Copy,
  Droplets,
  Dumbbell,
  ListPlus,
  RefreshCw,
  ScanBarcode,
  Sparkles,
  UtensilsCrossed,
  Utensils,
} from "lucide-react";
import { mlToOz } from "@anvil/shared";
import { useBackHandler } from "../../lib/back-navigation";
import { useScrollLock } from "../../lib/scroll-lock";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { cn } from "../ui/primitives";
import { useModeFlags } from "../../lib/app-mode";

export type QuickActionType =
  | "start_workout"
  | "log_food"
  | "ai_meal"
  | "scan_barcode"
  | "quick_water_250"
  | "quick_water_500"
  | "log_weight"
  | "copy_yesterday"
  | "recipes"
  | "create_routine"
  | "sync_health";

export function QuickActionSheet({
  open,
  onOpenChange,
  onAction,
  syncingHealth = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (action: QuickActionType) => void;
  syncingHealth?: boolean;
}) {
  const activeWorkout = useActiveWorkoutStore((s) => s.workout);
  const waterUnit = useAuthStore((s) => s.user?.water_unit ?? "ml");
  const flags = useModeFlags();

  useBackHandler(open, () => {
    onOpenChange(false);
    return true;
  });

  useScrollLock(open);

  if (!open) return null;

  const fire = (action: QuickActionType, keepOpen = false) => {
    if (!keepOpen) onOpenChange(false);
    onAction(action);
  };

  const allTiles: Array<{
    id: QuickActionType;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tint: string;
    badgeDot?: boolean;
  }> = [
    {
      id: "log_food",
      label: "Food",
      icon: Utensils,
      tint: "bg-ink/10 text-ink-soft",
    },
    {
      id: "start_workout",
      label: activeWorkout ? "Resume" : "Workout",
      icon: Dumbbell,
      tint: "bg-ink/10 text-ink-soft",
      badgeDot: Boolean(activeWorkout),
    },
    {
      id: "log_weight",
      label: "Measure",
      icon: Activity,
      tint: "bg-ink/10 text-ink-soft",
    },
    {
      id: "scan_barcode",
      label: "Scan",
      icon: ScanBarcode,
      tint: "bg-ink/10 text-ink-soft",
    },
  ];

  const allRows: Array<{
    id: QuickActionType;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    iconTint: string;
  }> = [
    {
      id: "copy_yesterday",
      title: "Copy Yesterday",
      subtitle: "Repeat meals",
      icon: Copy,
      iconTint: "bg-water/15 text-water",
    },
    {
      id: "recipes",
      title: "Recipes",
      subtitle: "Build & save",
      icon: UtensilsCrossed,
      iconTint: "bg-warning/15 text-warning",
    },
    {
      id: "create_routine",
      title: "Create Routine",
      subtitle: "Builder",
      icon: ListPlus,
      iconTint: "bg-success/15 text-success",
    },
  ];

  const nutritionActions = new Set<QuickActionType>(["log_food", "scan_barcode", "copy_yesterday", "recipes"]);
  const workoutActions = new Set<QuickActionType>(["start_workout", "create_routine"]);
  const allowed = (id: QuickActionType) =>
    (flags.nutrition || !nutritionActions.has(id)) && (flags.workouts || !workoutActions.has(id));
  const quickTiles = allTiles.filter((t) => allowed(t.id));
  const rows = allRows.filter((r) => allowed(r.id));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close quick actions"
        onClick={() => onOpenChange(false)}
        className="qa-backdrop absolute inset-0 bg-black/65 backdrop-blur-[2px] cursor-pointer"
      />

      {/* Compact bottom drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick Actions"
        className="qa-sheet relative w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-[28px] bg-surface border-t border-x border-ink/[0.10] shadow-2xl shadow-black/80 px-4 pt-2.5 pb-4 safe-pb font-nutrition"
      >
        {/* Drag Handle */}
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-ink/20" />

        {/* Header */}
        <div className="flex items-center justify-between px-1 mb-3.5">
          <h2 className="text-xl font-bold tracking-tight text-ink">Quick Actions</h2>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="text-sm font-semibold text-ink hover:text-ink-soft px-2 py-1 rounded-lg cursor-pointer"
          >
            Done
          </button>
        </div>

        {/* Quick Icon Tiles */}
        <div className={cn("grid gap-2 rounded-2xl bg-well border border-ink/[0.06] p-3 mb-3", quickTiles.length === 4 ? "grid-cols-4" : quickTiles.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {quickTiles.map((tile, ti) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                style={{ "--i": ti } as React.CSSProperties}
                onClick={() => fire(tile.id)}
                className="qa-item flex flex-col items-center gap-2 py-1 rounded-xl active:scale-95 transition-transform cursor-pointer group"
              >
                <div
                  className={cn(
                    "relative w-12 h-12 rounded-2xl flex items-center justify-center transition-colors group-hover:bg-ink/15",
                    tile.tint
                  )}
                >
                  <Icon className="w-5 h-5" />
                  {tile.badgeDot && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-success ring-2 ring-well animate-pulse" />
                  )}
                </div>
                <span className="text-xs font-medium text-ink-soft leading-none">
                  {tile.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Grouped Action List Card */}
        <div className="rounded-2xl bg-well border border-ink/[0.06] divide-y divide-ink/[0.06] overflow-hidden mb-3">
          {flags.nutrition && (
          <div style={{ "--i": 4 } as React.CSSProperties} className="qa-item flex items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-water/15 text-ink-soft flex items-center justify-center shrink-0">
                <Droplets className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink">Hydration</div>
                <div className="text-xs text-ink-faint">Quick water log</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => fire("quick_water_250", true)}
                className="rounded-lg bg-raised hover:bg-ink/15 border border-ink/[0.08] px-2.5 py-1.5 text-xs font-mono font-semibold text-ink-soft cursor-pointer active:scale-95 transition-transform"
              >
                +{waterUnit === "oz" ? `${mlToOz(250)}oz` : "250"}
              </button>
              <button
                type="button"
                onClick={() => fire("quick_water_500", true)}
                className="rounded-lg bg-raised hover:bg-ink/15 border border-ink/[0.08] px-2.5 py-1.5 text-xs font-mono font-semibold text-ink-soft cursor-pointer active:scale-95 transition-transform"
              >
                +{waterUnit === "oz" ? `${mlToOz(500)}oz` : "500"}
              </button>
            </div>
          </div>
          )}

          {flags.nutrition && (
            <button
              type="button"
              style={{ "--i": 5 } as React.CSSProperties}
              onClick={() => fire("ai_meal")}
              className="qa-item w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left bg-ink/10 hover:bg-ink/10 active:bg-ink/15 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-ink/15 text-ink-soft flex items-center justify-center shrink-0">
                  <Sparkles className="w-4.5 h-4.5" />
                </div>
                <span className="text-sm font-semibold text-ink truncate">Ask AI</span>
              </div>
              <div className="flex items-center gap-1 text-xs text-ink-soft shrink-0">
                <span>Describe or snap a meal</span>
                <ChevronRight className="w-4 h-4 text-ink-muted" />
              </div>
            </button>
          )}

          {rows.map((row, ri) => {
            const Icon = row.icon;
            return (
              <button
                key={row.id}
                type="button"
                style={{ "--i": 6 + ri } as React.CSSProperties}
                onClick={() => fire(row.id)}
                className="qa-item w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-ink/[0.04] active:bg-ink/[0.06] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={cn(
                      "w-9 h-9 rounded-xl flex items-center justify-center shrink-0",
                      row.iconTint
                    )}
                  >
                    <Icon className="w-4.5 h-4.5" />
                  </div>
                  <span className="text-sm font-semibold text-ink truncate">{row.title}</span>
                </div>
                <div className="flex items-center gap-1 text-xs text-ink-faint shrink-0">
                  <span>{row.subtitle}</span>
                  <ChevronRight className="w-4 h-4 text-ink-faint" />
                </div>
              </button>
            );
          })}
        </div>

        {/* Sync */}
        <div className="grid grid-cols-1 gap-2.5">
          <button
            type="button"
            disabled={syncingHealth}
            onClick={() => fire("sync_health", true)}
            style={{ "--i": 9 } as React.CSSProperties}
            className="qa-item h-11 rounded-2xl border border-ink/12 bg-raised hover:bg-raised-hover disabled:opacity-60 text-ink text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
          >
            <RefreshCw className={cn("w-4 h-4 text-success", syncingHealth && "animate-spin")} />
            {syncingHealth ? "Syncing..." : "Sync Health"}
          </button>
        </div>
      </div>
    </div>
  );
}
