import { useEffect, useRef, useState } from "react";
import { Dumbbell, Loader2, Pause, Play } from "lucide-react";
import { type MuscleGroup } from "@anvil/shared";
import { resolveExerciseMedia } from "../../lib/exercise-media";
import { cn } from "../ui/primitives";
import { MuscleMap } from "./MuscleMap";
import { ExerciseAnimation, ExerciseAnimationThumb } from "./ExerciseAnimation";
import { animationFor } from "../../lib/anim/classify";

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
  slug,
  imageUrls,
  primaryMuscle,
  className,
}: {
  name: string;
  slug?: string;
  imageUrls?: string[];
  primaryMuscle?: string | null;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const resolved = resolveExerciseMedia(name, imageUrls, slug);
  const src = resolved.length > 0 ? resolved[0] : null;
  const initials = getExerciseInitials(name);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if ((!src || failed) && animationFor({ slug, name })) {
    return (
      <ExerciseAnimationThumb
        exercise={{ slug, name, primaryMuscle }}
        className={cn("w-11 h-11 shrink-0", className)}
      />
    );
  }

  if (!src || failed) {
    return (
      <div
        className={cn(
          "w-11 h-11 rounded-full bg-[#2e2a26] border border-white/[0.06] flex items-center justify-center shrink-0 text-[#ece7e1]",
          className
        )}
      >
        {initials ? (
          <span className="text-xs font-semibold tracking-wide select-none">{initials}</span>
        ) : (
          <Dumbbell className="w-4 h-4 text-[#a39a91]" />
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
        className="w-full h-full object-contain p-0.5"
      />
    </div>
  );
}

export function ExerciseDemoPlayer({
  name,
  slug,
  imageUrls,
  primaryMuscle,
  secondaryMuscles = [],
}: {
  name: string;
  slug?: string;
  imageUrls?: string[];
  primaryMuscle: MuscleGroup;
  secondaryMuscles?: MuscleGroup[];
}) {
  const validCandidates = resolveExerciseMedia(name, imageUrls, slug);
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set());
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [canvasFrozen, setCanvasFrozen] = useState(false);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const usable = validCandidates.filter((u) => !failedUrls.has(u));
  const currentIdx = usable.length > 0 ? frame % usable.length : 0;
  const activeUrl = usable[currentIdx] ?? "";
  const isVideo = /\.(mp4|webm)(\?.*)?$/i.test(activeUrl);
  const isGif = /\.gif(\?.*)?$/i.test(activeUrl);
  const isMultiFrame = usable.length > 1;
  const isRepDb = /RepDB\/exercise-dataset/i.test(activeUrl);

  useEffect(() => {
    setFailedUrls(new Set());
    setFrame(0);
    setPlaying(true);
    setLoaded(false);
    setCanvasFrozen(false);
  }, [name]);

  useEffect(() => {
    setLoaded(false);
    setCanvasFrozen(false);
  }, [activeUrl]);

  // Multi-frame cycle for start/peak illustrated stills (e.g. RepDB)
  useEffect(() => {
    if (!playing || !isMultiFrame) return;
    const id = setInterval(() => {
      setFrame((prev) => (prev + 1) % usable.length);
    }, 1100);
    return () => clearInterval(id);
  }, [playing, isMultiFrame, usable.length]);

  const handleTogglePlay = () => {
    if (isGif && !isMultiFrame) {
      const nextPlaying = !playing;
      if (!nextPlaying) {
        const img = imgRef.current;
        const canvas = canvasRef.current;
        if (img && canvas && img.naturalWidth > 0 && img.naturalHeight > 0) {
          try {
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.clearRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              setCanvasFrozen(true);
            }
          } catch {
            setCanvasFrozen(false);
          }
        }
      } else {
        setCanvasFrozen(false);
      }
      setPlaying(nextPlaying);
      return;
    }

    setPlaying((p) => !p);
  };

  if (usable.length === 0 && animationFor({ slug, name })) {
    return <ExerciseAnimation exercise={{ slug, name, primaryMuscle }} />;
  }

  if (usable.length === 0) {
    return (
      <MuscleMap
        primaryMuscle={primaryMuscle}
        secondaryMuscles={secondaryMuscles}
      />
    );
  }

  return (
    <div className="relative rounded-2xl overflow-hidden bg-white border border-white/[0.08] shadow-sm">
      <div className="relative aspect-[4/3] max-h-72 w-full flex items-center justify-center bg-white">
        {!loaded && (
          <div className="absolute inset-0 flex items-center justify-center bg-white">
            <Loader2 className="w-6 h-6 text-accent animate-spin" />
          </div>
        )}

        {isVideo ? (
          <video
            key={activeUrl}
            src={activeUrl}
            autoPlay
            loop
            muted
            playsInline
            onLoadedData={() => setLoaded(true)}
            onError={() =>
              setFailedUrls((prev) => {
                const next = new Set(prev);
                next.add(activeUrl);
                return next;
              })
            }
            className={cn(
              "w-full h-full object-contain transition-opacity duration-200",
              loaded ? "opacity-100" : "opacity-0"
            )}
          />
        ) : (
          <>
            <img
              ref={imgRef}
              key={activeUrl}
              src={activeUrl}
              crossOrigin={isGif ? "anonymous" : undefined}
              alt={`${name} demonstration${isMultiFrame ? ` step ${currentIdx + 1}` : ""}`}
              onLoad={() => setLoaded(true)}
              onError={() =>
                setFailedUrls((prev) => {
                  const next = new Set(prev);
                  next.add(activeUrl);
                  return next;
                })
              }
              className={cn(
                "w-full h-full object-contain p-2 transition-opacity duration-200",
                loaded && !canvasFrozen ? "opacity-100" : "opacity-0"
              )}
            />
            {isGif && (
              <canvas
                ref={canvasRef}
                aria-hidden={!canvasFrozen}
                className={cn(
                  "absolute inset-0 w-full h-full object-contain p-2 pointer-events-none",
                  canvasFrozen ? "opacity-100" : "opacity-0"
                )}
              />
            )}
          </>
        )}

        {/* Circular top-right pause / play button */}
        {(isGif || isMultiFrame) && loaded && (
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={playing ? "Pause demonstration" : "Play demonstration"}
            className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/35 hover:bg-black/50 backdrop-blur-sm text-white flex items-center justify-center transition-colors cursor-pointer shadow"
          >
            {playing ? (
              <Pause className="w-4 h-4 fill-white" />
            ) : (
              <Play className="w-4 h-4 fill-white ml-0.5" />
            )}
          </button>
        )}

        {/* Subtle bottom-left RepDB attribution for free-tier compliance */}
        {isRepDb && (
          <a
            href="https://repdb.co"
            target="_blank"
            rel="noreferrer"
            className="absolute bottom-2 left-2.5 px-1.5 py-0.5 rounded bg-black/10 hover:bg-black/20 text-xs font-medium text-neutral-600"
          >
            Exercise data by RepDB
          </a>
        )}

        {/* Multi-frame Start / Peak switcher pills */}
        {isMultiFrame && (
          <div className="absolute bottom-2.5 right-3 flex items-center gap-1">
            {usable.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setFrame(idx);
                  setPlaying(false);
                }}
                className={cn(
                  "px-2 py-0.5 rounded-full text-xs font-semibold transition-colors cursor-pointer shadow-sm",
                  idx === currentIdx
                    ? "bg-accent text-on-accent"
                    : "bg-black/40 text-white/90 hover:bg-black/60"
                )}
              >
                {usable.length === 2 ? (idx === 0 ? "Start" : "Peak") : `Step ${idx + 1}`}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
