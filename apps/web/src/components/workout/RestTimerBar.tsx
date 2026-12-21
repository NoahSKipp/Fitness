import { useEffect, useRef, useState } from "react";
import { Timer, X } from "lucide-react";
import { formatDuration } from "@anvil/shared";
import { useActiveWorkoutStore } from "../../stores/active-workout-store";
import { useAuthStore } from "../../stores/auth-store";
import { playRestCompleteAlert } from "../../lib/audio";
import { Button } from "../ui/primitives";

export function RestTimerBar() {
  const { restTimer, adjustRestTimer, clearRestTimer } = useActiveWorkoutStore();
  const soundEnabled = useAuthStore((s) => s.user?.rest_timer_sound ?? true);
  const [remaining, setRemaining] = useState(0);
  const alertedForRef = useRef<number | null>(null);

  useEffect(() => {
    if (!restTimer) {
      setRemaining(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((restTimer.endsAt - Date.now()) / 1000));
      setRemaining(rem);
      if (rem === 0 && alertedForRef.current !== restTimer.endsAt) {
        alertedForRef.current = restTimer.endsAt;
        playRestCompleteAlert(soundEnabled);
        setTimeout(() => clearRestTimer(), 800);
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [restTimer, soundEnabled, clearRestTimer]);

  if (!restTimer) return null;

  const pct = Math.max(0, Math.min(100, (remaining / Math.max(1, restTimer.totalSeconds)) * 100));

  return (
    <div className="animate-fade-up border-t border-accent/30 bg-[#100f0d] px-4 py-3 shrink-0 safe-pb">
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <Timer className="w-5 h-5 text-accent shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-medium text-[#a39a91] truncate">Rest · {restTimer.exerciseName}</div>
            <div className={`text-2xl font-extrabold tabular-nums leading-tight transition-colors ${remaining <= 5 ? "text-accent" : "text-white"}`}>
              {formatDuration(remaining)}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button size="sm" variant="secondary" onClick={() => adjustRestTimer(-15)}>
            -15s
          </Button>
          <Button size="sm" variant="secondary" onClick={() => adjustRestTimer(15)}>
            +15s
          </Button>
          <Button size="sm" variant="outline" onClick={clearRestTimer}>
            <X className="w-3.5 h-3.5 mr-0.5" /> Skip
          </Button>
        </div>
      </div>
      <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-300 ease-linear"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
