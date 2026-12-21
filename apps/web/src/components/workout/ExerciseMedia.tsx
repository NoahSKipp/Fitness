import { useEffect, useState } from "react";
import { Dumbbell, Pause, Play } from "lucide-react";
import type { MuscleGroup } from "@anvil/shared";
import { cn } from "../ui/primitives";
import { MuscleMap } from "./MuscleMap";

export function getExerciseInitials(name: string): string {
  const cleaned = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return "";
  if (cleaned.length === 1) return cleaned[0].slice(0, 2).toUpperCase();
  return (cleaned[0][0] + cleaned[1][0]).toUpperCase();
}

export function ExerciseThumbnail({
  name,
  imageUrls,
  className,
}: {
  name: string;
  imageUrls?: string[];
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = imageUrls && imageUrls.length > 0 ? imageUrls[0] : null;
  const initials = getExerciseInitials(name);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={cn(
          "w-11 h-11 rounded-full bg-[#2C2C2E] border border-white/[0.06] flex items-center justify-center shrink-0 text-[#E5E7EB]",
          className
        )}
      >
        {initials ? (
          <span className="text-xs font-semibold tracking-wide select-none">{initials}</span>
        ) : (
          <Dumbbell className="w-4 h-4 text-[#8E8E93]" />
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "w-11 h-11 rounded-full overflow-hidden bg-white border border-white/10 shrink-0",
        className
      )}
    >
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}

export function ExerciseDemoPlayer({
  name,
  imageUrls,
  primaryMuscle,
  secondaryMuscles = [],
}: {
  name: string;
  imageUrls?: string[];
  primaryMuscle: MuscleGroup;
  secondaryMuscles?: MuscleGroup[];
}) {
  const validCandidates = (imageUrls ?? []).filter((u) => typeof u === "string" && u.trim().length > 0);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set());
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);

  const usable = validCandidates.filter((u) => !failedUrls.has(u));

  useEffect(() => {
    setFailedUrls(new Set());
    setFrame(0);
    setPlaying(true);
  }, [name]);

  useEffect(() => {
    if (!playing || usable.length < 2) return;
    const id = setInterval(() => {
      setFrame((prev) => (prev + 1) % usable.length);
    }, 1100);
    return () => clearInterval(id);
  }, [playing, usable.length]);

  if (usable.length === 0) {
    return (
      <MuscleMap
        primaryMuscle={primaryMuscle}
        secondaryMuscles={secondaryMuscles}
      />
    );
  }

  const currentIdx = frame % usable.length;
  const activeUrl = usable[currentIdx];
  const isVideo = /\.(mp4|webm)(\?.*)?$/i.test(activeUrl);

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#000000] border border-white/[0.08]">
      <div className="aspect-[16/10] sm:aspect-[4/3] max-h-72 w-full flex items-center justify-center bg-black">
        {isVideo ? (
          <video
            key={activeUrl}
            src={activeUrl}
            autoPlay
            loop
            muted
            playsInline
            onError={() =>
              setFailedUrls((prev) => {
                const next = new Set(prev);
                next.add(activeUrl);
                return next;
              })
            }
            className="w-full h-full object-contain"
          />
        ) : (
          <img
            key={activeUrl}
            src={activeUrl}
            alt={`${name} demonstration frame ${currentIdx + 1}`}
            onError={() =>
              setFailedUrls((prev) => {
                const next = new Set(prev);
                next.add(activeUrl);
                return next;
              })
            }
            className="w-full h-full object-contain transition-opacity duration-200"
          />
        )}
      </div>

      {usable.length > 1 && (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#161618]/95 border-t border-white/[0.06]">
          <div className="flex items-center gap-1.5">
            {usable.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setFrame(idx);
                  setPlaying(false);
                }}
                className={cn(
                  "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer",
                  idx === currentIdx
                    ? "bg-[#0085FF] text-white"
                    : "bg-white/6 text-[#8E8E93] hover:text-white"
                )}
              >
                Step {idx + 1}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-md bg-white/8 hover:bg-white/14 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
          >
            {playing ? (
              <>
                <Pause className="w-3 h-3" /> Pause
              </>
            ) : (
              <>
                <Play className="w-3 h-3 fill-white" /> Play Demo
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
