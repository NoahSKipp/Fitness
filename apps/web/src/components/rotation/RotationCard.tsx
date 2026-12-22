import { useState } from "react";
import { Settings2 } from "lucide-react";
import { skipSlot } from "../../lib/rotation";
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
      <Card className={cn("p-4", className)}>
        <div className="text-xs text-[#a39a91]">Next up</div>
        <div className="mt-1 text-base font-semibold text-white">Plan your training week</div>
        <p className="mt-0.5 text-sm text-[#8a8178]">Pick routines or a folder and add rest days. This card then shows what is next.</p>
        <Button size="sm" variant="secondary" className="mt-3" onClick={() => setSetupOpen(true)}>
          Set up rotation
        </Button>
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
  const total = rotation.slots.length;
  const position = `Day ${state.currentIndex + 1} of ${total}`;
  let eyebrow = "Next up";
  let title = "";
  let detail = "";
  let canStart = false;
  if (state.doneToday) {
    eyebrow = "Done for today";
    title = nextLabel;
    detail = state.nextIsRest ? "Up next, tomorrow" : "Up next";
  } else if (state.isRest) {
    eyebrow = "Today";
    title = "Rest day";
    detail = `Next: ${nextLabel}`;
  } else {
    title = cur?.name ?? "Deleted routine";
    detail = cur ? `${cur.exercises.length} exercises · ${cur.exercises.reduce((s, e) => s + e.sets.length, 0)} sets` : "This routine was deleted. Edit the rotation.";
    if (state.resetToday) detail = `Rotation restarted. ${detail}`;
    canStart = Boolean(cur);
  }

  return (
    <Card className={cn("p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[#a39a91]">
          {eyebrow} <span className="text-[#6f675f]">· {position}</span>
        </span>
        <button type="button" aria-label="Edit rotation" onClick={() => setSetupOpen(true)} className="-m-1 p-1 text-[#8a8178] hover:text-white cursor-pointer">
          <Settings2 className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-1 text-lg font-semibold leading-snug text-white">{title}</div>
      <div className="mt-0.5 text-sm text-[#8a8178]">{detail}</div>

      <div className="mt-3 flex items-center gap-2">
        {canStart && (
          <Button className="flex-1" onClick={start} disabled={hasActive}>
            {hasActive ? "Workout in progress" : "Start workout"}
          </Button>
        )}
        {!compact || !canStart ? (
          <button
            type="button"
            onClick={() => void persist(skipSlot(rotation, state, today))}
            className={cn("text-sm text-[#a39a91] hover:text-white cursor-pointer", canStart ? "px-3 py-2" : "")}
          >
            Skip
          </button>
        ) : null}
      </div>
      {setup}
    </Card>
  );
}
