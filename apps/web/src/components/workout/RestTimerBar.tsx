import { useEffect, useRef, useState } from "react";
import { Timer, X } from "lucide-react";
import { formatDuration } from "@ironspark/shared";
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
    <div className="border-t border-[#3B82F6]/30 bg-[#0F1829] px-4 py-3 shrink-0">
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <Timer className="w-4 h-4 text-[#60A5FA] shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] text-[#9CA3AF] truncate">{restTimer.exerciseName}</div>
            <div className="font-mono text-lg font-bold text-white tabular-nums leading-tight">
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
          className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#06B6D4] transition-all duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
