import { useEffect, useMemo, useState } from "react";
import { Pause, Play } from "lucide-react";
import { exerciseArtFolder, exerciseArtFrames } from "../../lib/exercise-art";
import { cn } from "../ui/primitives";

interface ExerciseLike {
  slug?: string | null;
  name: string;
}

/** Frame order for one repetition: start, mid, end, mid. */
const SEQUENCE = [0, 1, 2, 1];
const HOLD_MS = 750;

export function hasExerciseArt(ex: ExerciseLike): boolean {
  return exerciseArtFolder(ex) !== null;
}

function Frames({ frames, active, className }: { frames: string[]; active: number; className?: string }) {
  return (
    <>
      {frames.map((src, i) => (
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          loading="lazy"
          className={cn(
            "absolute inset-0 h-full w-full object-contain transition-opacity duration-200",
            i === active ? "opacity-100" : "opacity-0",
            className
          )}
        />
      ))}
    </>
  );
}

/** Looping pose illustration (Workout Guide / Everkinetic, CC BY-SA 4.0). */
export function ExerciseArt({
  exercise,
  className,
  controls = true,
}: {
  exercise: ExerciseLike;
  className?: string;
  controls?: boolean;
}) {
  const folder = exerciseArtFolder(exercise);
  const frames = useMemo(() => (folder ? exerciseArtFrames(folder) : []), [folder]);
  const reduced = typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [playing, setPlaying] = useState(!reduced);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!folder || !playing) return;
    const id = setInterval(() => setStep((s) => (s + 1) % SEQUENCE.length), HOLD_MS);
    return () => clearInterval(id);
  }, [folder, playing]);

  if (!folder) return null;
  return (
    <div
      className={cn(
        "relative aspect-[4/3] w-full max-w-full max-h-64 rounded-2xl bg-[#0f0d0b] border border-white/[0.08] overflow-hidden",
        className
      )}
    >
      <Frames frames={frames} active={SEQUENCE[step]} className="px-4 pt-4 pb-8" />
      <span className="absolute bottom-2 left-0 right-0 text-center text-[10px] text-white/35 select-none">Illustration: Workout Guide</span>
      {controls && (
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? "Pause demonstration" : "Play demonstration"}
          className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/40 hover:bg-black/60 text-white flex items-center justify-center cursor-pointer"
        >
          {playing ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white ml-0.5" />}
        </button>
      )}
    </div>
  );
}

/** Small round still for lists (mid pose). */
export function ExerciseArtThumb({ exercise, className }: { exercise: ExerciseLike; className?: string }) {
  const folder = exerciseArtFolder(exercise);
  if (!folder) return null;
  const src = exerciseArtFrames(folder)[1];
  return (
    <div className={cn("relative overflow-hidden rounded-full bg-[#0f0d0b] border border-white/10", className)}>
      <img src={src} alt="" draggable={false} loading="lazy" className="absolute inset-0 h-full w-full object-contain scale-110" />
    </div>
  );
}
