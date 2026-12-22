import { useState } from "react";
import { BedDouble, CalendarClock, CheckCircle2, Play, Settings2, SkipForward } from "lucide-react";
import { skipSlot, startAtSlot } from "../../lib/rotation";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { Button, Card, Skeleton, cn, useToast } from "../ui/primitives";
import { RotationSetupModal } from "./RotationSetupModal";
import { useRotation } from "./useRotation";

/** "Next up" from the user's routine rotation. Empty until a rotation is set up. */
export function RotationCard({ className, compact = false }: { className?: string; compact?: boolean }) {
  const { rotation, state, routines, routineById, today } = useRotation();
  const startWorkout = useActiveWorkoutStore((s) => s.startWorkout);
  const hasActive = useActiveWorkoutStore((s) => Boolean(s.workout));
  const updatePreferences = useAuthStore((s) => s.updatePreferences);
  const { toast } = useToast();
  const [setupOpen, setSetupOpen] = useState(false);

  const setup = <RotationSetupModal open={setupOpen} onOpenChange={setSetupOpen} routines={routines} current={rotation} />;

  if (!rotation) {
    return (
      <Card className={cn("p-5 space-y-3", className)}>
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-accent" />
          <h2 className="text-base font-semibold text-white">Next up</h2>
        </div>
        <div className="rounded-xl border border-dashed border-white/10 bg-[#0d0c0a] p-4 text-center space-y-2">
          <p className="text-sm text-[#d8d0c8]">Set up a routine rotation</p>
          <p className="text-xs text-[#8a8178]">Pick a folder or routines, add rest days, and Anvil shows what is next.</p>
          <Button size="sm" onClick={() => setSetupOpen(true)}>
            Set up rotation
          </Button>
        </div>
        {setup}
      </Card>
    );
  }

  if (!state) return <Skeleton className="h-28 w-full rounded-2xl" />;

  const cur = state.currentRoutineId ? routineById.get(state.currentRoutineId) : null;
  const nxt = state.nextRoutineId ? routineById.get(state.nextRoutineId) : null;
  const nextLabel = state.nextIsRest ? "Rest day" : nxt?.name ?? "Deleted routine";

  const persist = async (next: typeof rotation) => {
    try {
      await updatePreferences({ routine_rotation: next });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update the rotation", "error");
    }
  };

  const start = async () => {
    if (!cur) return;
    try {
      await startWorkout({ routineId: cur.id });
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not start the workout", "error");
    }
  };

  // What the headline shows
  let eyebrow = "Next up";
  let title = "";
  let tone: "workout" | "rest" | "done" = "workout";
  let detail = "";
  if (state.doneToday) {
    tone = "done";
    eyebrow = "Done for today";
    title = `Next: ${nextLabel}`;
    detail = "The rotation moved on after your logged workout.";
  } else if (state.isRest) {
    tone = "rest";
    eyebrow = "Today";
    title = "Rest day";
    detail = `Next up: ${nextLabel}`;
  } else {
    title = cur?.name ?? "Deleted routine";
    detail = cur ? `${cur.exercises.length} exercises · ${cur.exercises.reduce((s, e) => s + e.sets.length, 0)} sets` : "This routine was deleted. Edit the rotation.";
    if (state.resetToday) detail = `Rotation reset to the start. ${detail}`;
  }

  return (
    <Card className={cn("p-5 space-y-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="w-4 h-4 text-accent" />
          <h2 className="text-base font-semibold text-white">{eyebrow}</h2>
        </div>
        <button type="button" aria-label="Edit rotation" onClick={() => setSetupOpen(true)} className="p-1.5 text-[#a39a91] hover:text-white cursor-pointer">
          <Settings2 className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-3">
        <div
          className={cn(
            "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl",
            tone === "rest" ? "bg-sky-400/15 text-sky-300" : tone === "done" ? "bg-emerald-400/15 text-emerald-300" : "bg-accent/15 text-accent"
          )}
        >
          {tone === "rest" ? <BedDouble className="w-5 h-5" /> : tone === "done" ? <CheckCircle2 className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold text-white">{title}</div>
          <div className="text-xs text-[#8a8178]">{detail}</div>
        </div>
        {tone === "workout" && cur && (
          <Button size="sm" onClick={start} disabled={hasActive}>
            Start
          </Button>
        )}
      </div>

      {!compact && (
        <div className="flex items-center gap-1.5 overflow-x-auto pt-1" aria-label="Rotation cycle">
          {rotation.slots.map((slot, i) => {
            const r = slot.routine_id ? routineById.get(slot.routine_id) : null;
            const isCur = i === state.currentIndex && !state.doneToday;
            return (
              <button
                key={i}
                type="button"
                title="Make this today's slot"
                onClick={() => void persist(startAtSlot(rotation, state, i, today))}
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors",
                  isCur ? "bg-accent text-on-accent" : slot.routine_id ? "bg-white/[0.06] text-[#a39a91]" : "bg-sky-400/10 text-sky-300"
                )}
              >
                {slot.routine_id ? r?.name ?? "?" : "Rest"}
              </button>
            );
          })}
          <button
            type="button"
            title="Skip to the next slot"
            onClick={() => void persist(skipSlot(rotation, state, today))}
            className="shrink-0 rounded-full p-1.5 text-[#a39a91] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {setup}
    </Card>
  );
}
