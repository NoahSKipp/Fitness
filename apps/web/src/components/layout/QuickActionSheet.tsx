import {
  Droplets,
  Dumbbell,
  ListPlus,
  Play,
  Plus,
  ScanBarcode,
  Scale,
  Share2,
  Sparkles,
  Utensils,
} from "lucide-react";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { Modal } from "../ui/primitives";

export type QuickActionType =
  | "start_workout"
  | "log_food"
  | "ai_meal"
  | "scan_barcode"
  | "quick_water"
  | "log_weight"
  | "create_routine"
  | "share_post";

export function QuickActionSheet({
  open,
  onOpenChange,
  onAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (action: QuickActionType) => void;
}) {
  const activeWorkout = useActiveWorkoutStore((s) => s.workout);

  const actions: Array<{
    id: QuickActionType;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
  }> = [
    {
      id: "start_workout",
      label: activeWorkout ? "Resume Workout" : "Start Workout",
      subtitle: activeWorkout ? activeWorkout.title : "Log sets & rest timer",
      icon: activeWorkout ? Play : Dumbbell,
      accent: "bg-[#1780EA]/20 text-[#60A5FA] border-[#1780EA]/30",
    },
    {
      id: "log_food",
      label: "Log Food",
      subtitle: "Search DB, custom or quick add",
      icon: Utensils,
      accent: "bg-[#10B981]/20 text-[#34D399] border-[#10B981]/30",
    },
    {
      id: "ai_meal",
      label: "AI Meal Log",
      subtitle: "Photo or text to macros",
      icon: Sparkles,
      accent: "bg-[#8B5CF6]/20 text-[#C4B5FD] border-[#8B5CF6]/30",
    },
    {
      id: "scan_barcode",
      label: "Scan Barcode",
      subtitle: "OpenFoodFacts lookup",
      icon: ScanBarcode,
      accent: "bg-[#06B6D4]/20 text-[#22D3EE] border-[#06B6D4]/30",
    },
    {
      id: "quick_water",
      label: "+250 ml Water",
      subtitle: "Instant hydration entry",
      icon: Droplets,
      accent: "bg-[#0EA5E9]/20 text-[#38BDF8] border-[#0EA5E9]/30",
    },
    {
      id: "log_weight",
      label: "Log Weight",
      subtitle: "Record today's check-in",
      icon: Scale,
      accent: "bg-[#F59E0B]/20 text-[#FBBF24] border-[#F59E0B]/30",
    },
    {
      id: "create_routine",
      label: "Create Routine",
      subtitle: "Open workout builder",
      icon: ListPlus,
      accent: "bg-[#1780EA]/15 text-[#93C5FD] border-white/10",
    },
    {
      id: "share_post",
      label: "Share Post",
      subtitle: "Post to friends feed",
      icon: Share2,
      accent: "bg-[#F43F5E]/15 text-[#FDA4AF] border-[#F43F5E]/25",
    },
  ];

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Quick Actions"
      description="Jump straight into logging food, training, water, or sharing."
      maxWidth="max-w-md"
    >
      <div className="grid grid-cols-2 gap-2.5">
        {actions.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onOpenChange(false);
                onAction(item.id);
              }}
              className="group flex flex-col items-start gap-2.5 rounded-xl bg-[#0B0E14] hover:bg-[#171F2E] border border-white/[0.08] hover:border-white/20 p-3.5 text-left transition-all active:scale-[0.98] cursor-pointer"
            >
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center ${item.accent}`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0 w-full">
                <div className="text-sm font-semibold text-white truncate flex items-center gap-1">
                  {item.label}
                </div>
                <div className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                  {item.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-[#6B7280]">
        <Plus className="w-3 h-3" /> Tap outside or press back to close
      </div>
    </Modal>
  );
}
