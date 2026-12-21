import {
  Activity,
  ChevronRight,
  Copy,
  Droplets,
  Dumbbell,
  ListPlus,
  RefreshCw,
  ScanBarcode,
  Share2,
  Sparkles,
  Utensils,
} from "lucide-react";
import { mlToOz } from "@anvil/shared";
import { useBackHandler } from "../../lib/back-navigation";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { cn } from "../ui/primitives";

export type QuickActionType =
  | "start_workout"
  | "log_food"
  | "ai_meal"
  | "scan_barcode"
  | "quick_water_250"
  | "quick_water_500"
  | "log_weight"
  | "copy_yesterday"
  | "create_routine"
  | "share_post"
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

  useBackHandler(open, () => {
    onOpenChange(false);
    return true;
  });

  if (!open) return null;

  const fire = (action: QuickActionType, keepOpen = false) => {
    if (!keepOpen) onOpenChange(false);
    onAction(action);
  };

  const quickTiles: Array<{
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
      tint: "bg-[#1780EA]/20 text-[#60A5FA]",
    },
    {
      id: "start_workout",
      label: activeWorkout ? "Resume" : "Workout",
      icon: Dumbbell,
      tint: "bg-[#1780EA]/20 text-[#60A5FA]",
      badgeDot: Boolean(activeWorkout),
    },
    {
      id: "log_weight",
      label: "Measure",
      icon: Activity,
      tint: "bg-[#1780EA]/20 text-[#60A5FA]",
    },
    {
      id: "scan_barcode",
      label: "Scan",
      icon: ScanBarcode,
      tint: "bg-[#1780EA]/20 text-[#60A5FA]",
    },
  ];

  const rows: Array<{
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
      iconTint: "bg-[#06B6D4]/15 text-[#22D3EE]",
    },
    {
      id: "create_routine",
      title: "Create Routine",
      subtitle: "Builder",
      icon: ListPlus,
      iconTint: "bg-[#10B981]/15 text-[#34D399]",
    },
    {
      id: "share_post",
      title: "Share Workout",
      subtitle: "Social feed",
      icon: Share2,
      iconTint: "bg-[#F43F5E]/15 text-[#FB7185]",
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close quick actions"
        onClick={() => onOpenChange(false)}
        className="absolute inset-0 bg-black/65 backdrop-blur-[2px] cursor-pointer"
      />

      {/* Sparky-style Compact Bottom Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Quick Actions"
        className="relative w-full max-w-md rounded-t-[28px] bg-[#141923] border-t border-x border-white/[0.10] shadow-2xl shadow-black/80 px-4 pt-2.5 pb-4 safe-pb font-nutrition animate-in slide-in-from-bottom duration-200"
      >
        {/* Drag Handle */}
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />

        {/* Header */}
        <div className="flex items-center justify-between px-1 mb-3.5">
          <h2 className="text-xl font-bold tracking-tight text-white">Quick Actions</h2>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="text-sm font-semibold text-[#1780EA] hover:text-[#60A5FA] px-2 py-1 rounded-lg cursor-pointer"
          >
            Done
          </button>
        </div>

        {/* Top 4-Column Quick Icon Tiles */}
        <div className="grid grid-cols-4 gap-2 rounded-2xl bg-[#0D1119] border border-white/[0.06] p-3 mb-3">
          {quickTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.id}
                type="button"
                onClick={() => fire(tile.id)}
                className="flex flex-col items-center gap-2 py-1 rounded-xl active:scale-95 transition-transform cursor-pointer group"
              >
                <div
                  className={cn(
                    "relative w-12 h-12 rounded-2xl flex items-center justify-center transition-colors group-hover:bg-[#1780EA]/30",
                    tile.tint
                  )}
                >
                  <Icon className="w-5 h-5" />
                  {tile.badgeDot && (
                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#34D399] ring-2 ring-[#0D1119] animate-pulse" />
                  )}
                </div>
                <span className="text-[11px] font-medium text-[#E5E7EB] leading-none">
                  {tile.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Grouped Action List Card */}
        <div className="rounded-2xl bg-[#0D1119] border border-white/[0.06] divide-y divide-white/[0.06] overflow-hidden mb-3">
          {/* Hydration Inline Quick Add Row */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#0EA5E9]/15 text-[#38BDF8] flex items-center justify-center shrink-0">
                <Droplets className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white">Hydration</div>
                <div className="text-[11px] text-[#6B7280]">Quick water log</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => fire("quick_water_250", true)}
                className="rounded-lg bg-[#1A2333] hover:bg-[#1780EA]/25 border border-white/[0.08] px-2.5 py-1.5 text-[11px] font-mono font-semibold text-[#38BDF8] cursor-pointer active:scale-95 transition-transform"
              >
                +{waterUnit === "oz" ? `${mlToOz(250)}oz` : "250"}
              </button>
              <button
                type="button"
                onClick={() => fire("quick_water_500", true)}
                className="rounded-lg bg-[#1A2333] hover:bg-[#1780EA]/25 border border-white/[0.08] px-2.5 py-1.5 text-[11px] font-mono font-semibold text-[#38BDF8] cursor-pointer active:scale-95 transition-transform"
              >
                +{waterUnit === "oz" ? `${mlToOz(500)}oz` : "500"}
              </button>
            </div>
          </div>

          {rows.map((row) => {
            const Icon = row.icon;
            return (
              <button
                key={row.id}
                type="button"
                onClick={() => fire(row.id)}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-white/[0.04] active:bg-white/[0.06] transition-colors cursor-pointer"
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
                  <span className="text-sm font-semibold text-white truncate">{row.title}</span>
                </div>
                <div className="flex items-center gap-1 text-xs text-[#6B7280] shrink-0">
                  <span>{row.subtitle}</span>
                  <ChevronRight className="w-4 h-4 text-[#4B5563]" />
                </div>
              </button>
            );
          })}
        </div>

        {/* Bottom 2-Column Pill Actions (matching Screenshot 2) */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => fire("ai_meal")}
            className="h-11 rounded-2xl border border-[#1780EA]/65 bg-[#1780EA]/12 hover:bg-[#1780EA]/22 text-[#60A5FA] text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            Ask AI
          </button>

          <button
            type="button"
            disabled={syncingHealth}
            onClick={() => fire("sync_health", true)}
            className="h-11 rounded-2xl border border-white/12 bg-[#1D2432] hover:bg-[#252E40] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98] cursor-pointer"
          >
            <RefreshCw className={cn("w-4 h-4 text-[#34D399]", syncingHealth && "animate-spin")} />
            {syncingHealth ? "Syncing..." : "Sync Health"}
          </button>
        </div>
      </div>
    </div>
  );
}
