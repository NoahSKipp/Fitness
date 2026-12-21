import { useMemo } from "react";
import Body, { type ExtendedBodyPart, type Slug } from "react-muscle-highlighter";
import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "@anvil/shared";
import { cn } from "../ui/primitives";

interface MuscleMapProps {
  primaryMuscle?: MuscleGroup;
  secondaryMuscles?: MuscleGroup[];
  activeMuscles?: Partial<Record<MuscleGroup, number>>;
  className?: string;
  compact?: boolean;
  frameless?: boolean;
  hideLegend?: boolean;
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

const NEUTRAL_BODY_PARTS: Slug[] = ["head", "neck", "hands", "feet", "knees", "ankles"];
const HIDDEN_PARTS: Slug[] = ["hair"];
const HEATMAP_TIERS = ["#1B4D89", "#0C6FD1", "#0085FF"] as const;

function buildBodyData({
  primaryMuscle,
  secondaryMuscles = [],
  activeMuscles,
}: {
  primaryMuscle?: MuscleGroup;
  secondaryMuscles?: MuscleGroup[];
  activeMuscles?: Partial<Record<MuscleGroup, number>>;
}): ExtendedBodyPart[] {
  const bySlug = new Map<Slug, ExtendedBodyPart>();

  for (const slug of NEUTRAL_BODY_PARTS) {
    bySlug.set(slug, {
      slug,
      styles: { fill: "#3A3A3C" },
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
        color: "#225A9E",
        styles: { fill: "#225A9E" },
      });
    }
  }

  if (primaryMuscle) {
    for (const slug of MUSCLE_TO_SLUGS[primaryMuscle] ?? []) {
      bySlug.set(slug, {
        slug,
        color: "#0085FF",
        styles: { fill: "#0085FF" },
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
  const data = useMemo(() => buildBodyData({ activeMuscles }), [activeMuscles]);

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
        defaultFill="#2C2C2E"
        hiddenParts={HIDDEN_PARTS}
      />
      <Body
        data={data}
        side="back"
        gender="male"
        scale={0.12}
        border="none"
        defaultFill="#2C2C2E"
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
}: MuscleMapProps) {
  const data = useMemo(
    () => buildBodyData({ primaryMuscle, secondaryMuscles, activeMuscles }),
    [primaryMuscle, secondaryMuscles, activeMuscles]
  );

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
      className={cn(
        !frameless && "rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-3.5",
        className
      )}
    >
      <div
        className={cn(
          "grid grid-cols-2 gap-4 items-center pointer-events-none select-none",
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
            border="#48484A"
            defaultFill="#2C2C2E"
            hiddenParts={HIDDEN_PARTS}
          />
          {!hideLegend && (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73] mt-1.5">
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
            border="#48484A"
            defaultFill="#2C2C2E"
            hiddenParts={HIDDEN_PARTS}
          />
          {!hideLegend && (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73] mt-1.5">
              Back
            </span>
          )}
        </div>
      </div>

      {!hideLegend && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 text-[11px]">
          {activeMuscles ? (
            activeList.length > 0 ? (
              activeList.slice(0, 6).map(([muscle, count]) => (
                <span key={muscle} className="inline-flex items-center gap-1.5 text-[#E5E7EB]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0085FF]" />
                  <span>
                    {MUSCLE_GROUP_LABELS[muscle] ?? muscle}{" "}
                    <span className="text-[#8E8E93] tabular-nums">({count})</span>
                  </span>
                </span>
              ))
            ) : null
          ) : (
            <>
              {primaryMuscle && (
                <span className="inline-flex items-center gap-1.5 text-[#E5E7EB]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0085FF]" />
                  Primary: <strong>{MUSCLE_GROUP_LABELS[primaryMuscle]}</strong>
                </span>
              )}
              {visibleSecondary.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[#8E8E93]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#225A9E] border border-[#0085FF]/40" />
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
