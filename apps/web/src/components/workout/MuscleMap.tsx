import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import Body, { type ExtendedBodyPart, type Slug } from "react-muscle-highlighter";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "@anvil/shared";
import { useAccentShades } from "../../lib/appearance";
import { cn } from "../ui/primitives";

interface MuscleMapProps {
  primaryMuscle?: MuscleGroup;
  secondaryMuscles?: MuscleGroup[];
  activeMuscles?: Partial<Record<MuscleGroup, number>>;
  className?: string;
  compact?: boolean;
  frameless?: boolean;
  hideLegend?: boolean;
  /** Content of the box that opens when a muscle is hovered or tapped */
  renderDetails?: (region: MuscleRegion) => ReactNode;
}

/** One part of the drawing; a few muscles share one. */
export interface MuscleRegion {
  label: string;
  muscles: MuscleGroup[];
}

const MUSCLE_TO_SLUGS: Record<MuscleGroup, Slug[]> = {
  chest: ["chest"],
  upper_back: ["upper-back"],
  lats: ["upper-back"],
  lower_back: ["lower-back"],
  shoulders: ["deltoids"],
  biceps: ["biceps"],
  triceps: ["triceps"],
  forearms: ["forearm"],
  quads: ["quadriceps"],
  hamstrings: ["hamstring"],
  glutes: ["gluteal"],
  calves: ["calves"],
  abs: ["abs"],
  obliques: ["obliques"],
  traps: ["trapezius"],
  adductors: ["adductors"],
  abductors: ["gluteal"],
  full_body: [
    "chest",
    "upper-back",
    "lower-back",
    "deltoids",
    "biceps",
    "triceps",
    "quadriceps",
    "hamstring",
    "gluteal",
    "abs",
  ],
  cardio: ["quadriceps", "hamstring", "gluteal", "calves"],
};

// The library paints every part its own dark grey, so each one needs our neutral colour explicitly
const NEUTRAL_BODY_PARTS: Slug[] = [
  "head", "neck", "hands", "feet", "knees", "ankles", "tibialis",
  ...new Set(Object.values(MUSCLE_TO_SLUGS).flat()),
];
const REGION_LABELS: Partial<Record<Slug, string>> = {
  "upper-back": "Lats & Upper Back",
  gluteal: "Glutes & Abductors",
};

function regionOf(slug: Slug): MuscleRegion | null {
  const muscles = (Object.keys(MUSCLE_TO_SLUGS) as MuscleGroup[]).filter(
    (m) => m !== "full_body" && m !== "cardio" && MUSCLE_TO_SLUGS[m].includes(slug)
  );
  if (muscles.length === 0) return null;
  return { label: REGION_LABELS[slug] ?? MUSCLE_GROUP_LABELS[muscles[0]], muscles };
}

/** Exercises for the whole body colour every part, though none of them is named after it. */
export const worksWholeRegion = (muscle: string, region: MuscleRegion) =>
  (muscle === "full_body" || muscle === "cardio") &&
  region.muscles.some((m) => MUSCLE_TO_SLUGS[m].some((s) => MUSCLE_TO_SLUGS[muscle].includes(s)));

const BOX_WIDTH = 256;
const HIDDEN_PARTS: Slug[] = ["hair"];

export function buildBodyData({
  primaryMuscle,
  secondaryMuscles = [],
  activeMuscles,
  shades,
  neutral = "var(--color-raised-hover)",
}: {
  primaryMuscle?: MuscleGroup;
  secondaryMuscles?: MuscleGroup[];
  activeMuscles?: Partial<Record<MuscleGroup, number>>;
  shades: { accent: string; mid: string; dark: string; deep: string };
  neutral?: string;
}): ExtendedBodyPart[] {
  const HEATMAP_TIERS = [shades.deep, shades.mid, shades.mid] as const;
  const bySlug = new Map<Slug, ExtendedBodyPart>();

  for (const slug of NEUTRAL_BODY_PARTS) {
    bySlug.set(slug, {
      slug,
      styles: { fill: neutral },
    });
  }

  if (activeMuscles) {
    const slugScores = new Map<Slug, number>();
    for (const [muscleKey, rawScore] of Object.entries(activeMuscles) as Array<
      [MuscleGroup, number | undefined]
    >) {
      const score = rawScore ?? 0;
      if (score <= 0) continue;
      const slugs = MUSCLE_TO_SLUGS[muscleKey] ?? [];
      for (const slug of slugs) {
        slugScores.set(slug, (slugScores.get(slug) ?? 0) + score);
      }
    }

    const maxScore = Math.max(1, ...Array.from(slugScores.values()));
    for (const [slug, score] of slugScores.entries()) {
      const ratio = score / maxScore;
      const color =
        ratio >= 0.67
          ? HEATMAP_TIERS[2]
          : ratio >= 0.34
          ? HEATMAP_TIERS[1]
          : HEATMAP_TIERS[0];
      bySlug.set(slug, {
        slug,
        color,
        styles: { fill: color },
      });
    }
    return Array.from(bySlug.values());
  }

  // Secondary first so primary always wins on shared slugs (e.g. lats/upper_back)
  for (const sec of secondaryMuscles) {
    if (sec === primaryMuscle) continue;
    for (const slug of MUSCLE_TO_SLUGS[sec] ?? []) {
      bySlug.set(slug, {
        slug,
        color: shades.dark,
        styles: { fill: shades.dark },
      });
    }
  }

  if (primaryMuscle) {
    for (const slug of MUSCLE_TO_SLUGS[primaryMuscle] ?? []) {
      bySlug.set(slug, {
        slug,
        color: shades.accent,
        styles: { fill: shades.accent },
      });
    }
  }

  return Array.from(bySlug.values());
}

export function MiniMuscleSilhouette({
  activeMuscles,
  className,
}: {
  activeMuscles: Partial<Record<MuscleGroup, number>>;
  className?: string;
}) {
  const shades = useAccentShades();
  const data = useMemo(() => buildBodyData({ activeMuscles, shades }), [activeMuscles, shades.mid]);

  return (
    <div
      className={cn(
        "inline-flex items-center gap-0.5 pointer-events-none select-none [&_svg]:h-10 [&_svg]:w-auto",
        className
      )}
      aria-label="Muscle activation preview"
    >
      <Body
        data={data}
        side="front"
        gender="male"
        scale={0.12}
        border="none"
        defaultFill="var(--color-raised)"
        hiddenParts={HIDDEN_PARTS}
      />
      <Body
        data={data}
        side="back"
        gender="male"
        scale={0.12}
        border="none"
        defaultFill="var(--color-raised)"
        hiddenParts={HIDDEN_PARTS}
      />
    </div>
  );
}

export function MuscleMap({
  primaryMuscle,
  secondaryMuscles = [],
  activeMuscles,
  className,
  compact = false,
  frameless = false,
  hideLegend = false,
  renderDetails,
}: MuscleMapProps) {
  const shades = useAccentShades();
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<{ slug: Slug; x: number; y: number; pinned: boolean } | null>(null);
  const region = picked && regionOf(picked.slug);

  /** The part under the pointer, and where the box should go. The drawing names its shapes by id. */
  const partAt = (target: EventTarget) => {
    const path = target instanceof Element ? target.closest("path[id]") : null;
    if (!path || !root.current || !regionOf(path.id as Slug)) return null;
    const area = root.current.getBoundingClientRect();
    const shape = path.getBoundingClientRect();
    const figure = path.closest("svg")!.getBoundingClientRect();
    const onLeft = figure.left + figure.width / 2 < area.left + area.width / 2;
    // Beside the figure where there is room for it, else below the muscle
    if ((area.width - 400) / 2 > BOX_WIDTH) {
      return {
        slug: path.id as Slug,
        x: onLeft ? figure.left - area.left - BOX_WIDTH / 2 - 12 : figure.right - area.left + BOX_WIDTH / 2 + 12,
        y: Math.min(shape.top, figure.top + figure.height / 3) - area.top,
      };
    }
    return { slug: path.id as Slug, x: shape.left + shape.width / 2 - area.left, y: shape.bottom - area.top + 8 };
  };
  const onHover = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || picked?.pinned) return;
    const part = partAt(e.target);
    if (part?.slug !== picked?.slug) setPicked(part && { ...part, pinned: false });
  };
  const onTap = (e: MouseEvent) => {
    // Some parts are thinner than a finger: a near miss counts for the closest one
    let part = partAt(e.target);
    for (let r = 5; !part && r <= 15; r += 5) {
      for (let i = 0; !part && i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const near = document.elementFromPoint(e.clientX + r * Math.cos(angle), e.clientY + r * Math.sin(angle));
        if (near && e.currentTarget.contains(near)) part = partAt(near);
      }
    }
    setPicked(part && !(picked?.pinned && picked.slug === part.slug) ? { ...part, pinned: true } : null);
  };
  const pinned = Boolean(picked?.pinned);
  useEffect(() => {
    if (!pinned) return;
    const close = (e: Event) => {
      if (!(e.target instanceof Node && root.current?.contains(e.target))) setPicked(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPicked(null);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  const colored = useMemo(
    () => buildBodyData({ primaryMuscle, secondaryMuscles, activeMuscles, shades }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [primaryMuscle, secondaryMuscles, activeMuscles, shades.mid]
  );
  const data = region
    ? colored.map((p) => (p.slug === picked?.slug ? { ...p, styles: { ...p.styles, stroke: "var(--color-ink)", strokeWidth: 5 } } : p))
    : colored;

  const visibleSecondary = secondaryMuscles.filter(
    (m) => m !== primaryMuscle && Boolean(MUSCLE_TO_SLUGS[m])
  );

  const activeList = activeMuscles
    ? (Object.entries(activeMuscles) as Array<[MuscleGroup, number]>)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div
      ref={root}
      className={cn(
        "relative",
        !frameless && "rounded-xl bg-well border border-ink/[0.06] p-3.5",
        className
      )}
      onPointerLeave={() => !picked?.pinned && setPicked(null)}
    >
      {region && renderDetails && (
        <div
          role="status"
          className="pointer-events-none absolute z-20 max-w-full rounded-xl border border-ink/10 bg-raised p-3.5 shadow-lg shadow-black/30"
          style={{ top: picked!.y, left: `clamp(0px, ${picked!.x - BOX_WIDTH / 2}px, calc(100% - ${BOX_WIDTH}px))`, width: BOX_WIDTH }}
        >
          {renderDetails(region)}
        </div>
      )}
      <div
        onPointerMove={renderDetails && onHover}
        onClick={renderDetails && onTap}
        className={cn(
          "grid grid-cols-2 gap-4 items-center select-none",
          !renderDetails && "pointer-events-none",
          compact ? "max-w-[290px] mx-auto" : "max-w-[380px] mx-auto"
        )}
      >
        <div
          className={cn(
            "flex flex-col items-center [&_svg]:w-full [&_svg]:h-auto",
            compact ? "[&_svg]:max-h-48" : "[&_svg]:max-h-64"
          )}
        >
          <Body
            data={data}
            side="front"
            gender="male"
            scale={0.65}
            border="var(--color-ink-faint)"
            defaultFill="var(--color-raised)"
            hiddenParts={HIDDEN_PARTS}
          />
          {!hideLegend && (
            <span className="text-xs font-semibold text-ink-faint mt-1.5">
              Front
            </span>
          )}
        </div>

        <div
          className={cn(
            "flex flex-col items-center [&_svg]:w-full [&_svg]:h-auto",
            compact ? "[&_svg]:max-h-48" : "[&_svg]:max-h-64"
          )}
        >
          <Body
            data={data}
            side="back"
            gender="male"
            scale={0.65}
            border="var(--color-ink-faint)"
            defaultFill="var(--color-raised)"
            hiddenParts={HIDDEN_PARTS}
          />
          {!hideLegend && (
            <span className="text-xs font-semibold text-ink-faint mt-1.5">
              Back
            </span>
          )}
        </div>
      </div>

      {!hideLegend && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 text-xs">
          {activeMuscles ? (
            activeList.length > 0 ? (
              activeList.slice(0, 6).map(([muscle, count]) => (
                <span key={muscle} className="inline-flex items-center gap-1.5 text-ink-soft">
                  <span className="w-2.5 h-2.5 rounded-sm bg-accent" />
                  <span>
                    {MUSCLE_GROUP_LABELS[muscle] ?? muscle}{" "}
                    <span className="text-ink-muted tabular-nums">({count})</span>
                  </span>
                </span>
              ))
            ) : null
          ) : (
            <>
              {primaryMuscle && (
                <span className="inline-flex items-center gap-1.5 text-ink-soft">
                  <span className="w-2.5 h-2.5 rounded-sm bg-accent" />
                  Primary: <strong>{MUSCLE_GROUP_LABELS[primaryMuscle]}</strong>
                </span>
              )}
              {visibleSecondary.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-ink-muted">
                  <span className="w-2.5 h-2.5 rounded-sm border border-ink/40" style={{ backgroundColor: shades.dark }} />
                  Secondary: {visibleSecondary.map((m) => MUSCLE_GROUP_LABELS[m]).join(", ")}
                </span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
