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

const ALL_BODY_MUSCLES: MuscleGroup[] = [
  "chest",
  "upper_back",
  "lats",
  "lower_back",
  "shoulders",
  "biceps",
  "triceps",
  "forearms",
  "quads",
  "hamstrings",
  "glutes",
  "calves",
  "abs",
  "obliques",
  "traps",
  "adductors",
  "abductors",
];

function getMuscleStyle(
  muscle: MuscleGroup,
  primary: MuscleGroup | undefined,
  secondary: Set<MuscleGroup>,
  activeMuscles?: Partial<Record<MuscleGroup, number>>,
  maxActive = 1
): { fill: string; fillOpacity: number; stroke: string } {
  if (activeMuscles) {
    const score = activeMuscles[muscle] ?? 0;
    const fullBodyScore = activeMuscles.full_body ?? 0;
    const cardioScore =
      muscle === "quads" || muscle === "hamstrings" || muscle === "calves" || muscle === "glutes"
        ? activeMuscles.cardio ?? 0
        : 0;
    const total = score + fullBodyScore * 0.7 + cardioScore * 0.7;
    if (total > 0) {
      const ratio = Math.min(1, Math.max(0.32, total / Math.max(1, maxActive)));
      return {
        fill: "#0085FF",
        fillOpacity: ratio,
        stroke: ratio > 0.65 ? "#60B2FF" : "#0085FF",
      };
    }
    return { fill: "#2C2C2E", fillOpacity: 1, stroke: "rgba(255,255,255,0.06)" };
  }

  if (primary === "full_body") {
    return { fill: "#0085FF", fillOpacity: 0.8, stroke: "#60B2FF" };
  }
  if (primary === "cardio" && (muscle === "quads" || muscle === "hamstrings" || muscle === "calves" || muscle === "glutes")) {
    return { fill: "#0085FF", fillOpacity: 0.8, stroke: "#60B2FF" };
  }
  if (primary && muscle === primary) {
    return { fill: "#0085FF", fillOpacity: 1, stroke: "#60B2FF" };
  }
  if (secondary.has(muscle)) {
    return { fill: "#389BFF", fillOpacity: 0.45, stroke: "#389BFF" };
  }
  return { fill: "#2C2C2E", fillOpacity: 1, stroke: "rgba(255,255,255,0.06)" };
}

function BodyFrontSvg({
  st,
  className,
}: {
  st: (m: MuscleGroup) => { fill: string; fillOpacity: number; stroke: string };
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 230" className={className} aria-label="Front anatomy muscle map">
      <circle cx="60" cy="20" r="11" fill="#3F3F46" stroke="rgba(255,255,255,0.06)" strokeWidth="0.8" />
      <rect x="54" y="30" width="12" height="9" rx="3" fill="#3F3F46" />
      <path d="M40 42 L54 34 L54 44 L40 47 Z" {...st("traps")} strokeWidth="0.8" />
      <path d="M80 42 L66 34 L66 44 L80 47 Z" {...st("traps")} strokeWidth="0.8" />
      <ellipse cx="32" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />
      <ellipse cx="88" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />
      <path d="M41 47 Q60 44 60 54 L60 72 Q46 73 39 65 Z" {...st("chest")} strokeWidth="0.8" />
      <path d="M79 47 Q60 44 60 54 L60 72 Q74 73 81 65 Z" {...st("chest")} strokeWidth="0.8" />
      <path d="M23 62 Q19 76 23 89 L32 88 Q35 75 33 61 Z" {...st("biceps")} strokeWidth="0.8" />
      <path d="M97 62 Q101 76 97 89 L88 88 Q85 75 87 61 Z" {...st("biceps")} strokeWidth="0.8" />
      <path d="M22 92 L15 123 L23 125 L31 92 Z" {...st("forearms")} strokeWidth="0.8" />
      <path d="M98 92 L105 123 L97 125 L89 92 Z" {...st("forearms")} strokeWidth="0.8" />
      <ellipse cx="18" cy="130" rx="4.5" ry="6" fill="#3F3F46" />
      <ellipse cx="102" cy="130" rx="4.5" ry="6" fill="#3F3F46" />
      <rect x="49" y="74" width="22" height="11" rx="3" {...st("abs")} strokeWidth="0.8" />
      <rect x="49" y="87" width="22" height="11" rx="3" {...st("abs")} strokeWidth="0.8" />
      <rect x="50" y="100" width="20" height="14" rx="4" {...st("abs")} strokeWidth="0.8" />
      <path d="M40 69 L48 74 L48 111 L41 106 Q38 88 40 69 Z" {...st("obliques")} strokeWidth="0.8" />
      <path d="M80 69 L72 74 L72 111 L79 106 Q82 88 80 69 Z" {...st("obliques")} strokeWidth="0.8" />
      <path d="M45 116 L75 116 L67 132 L53 132 Z" fill="#3F3F46" stroke="rgba(255,255,255,0.06)" strokeWidth="0.8" />
      <path d="M38 113 L45 118 L43 138 L37 131 Z" {...st("abductors")} strokeWidth="0.8" />
      <path d="M82 113 L75 118 L77 138 L83 131 Z" {...st("abductors")} strokeWidth="0.8" />
      <path d="M53 133 L58 133 L56 164 L49 156 Z" {...st("adductors")} strokeWidth="0.8" />
      <path d="M67 133 L62 133 L64 164 L71 156 Z" {...st("adductors")} strokeWidth="0.8" />
      <path d="M39 130 L52 133 L52 172 L41 171 Q36 150 39 130 Z" {...st("quads")} strokeWidth="0.8" />
      <path d="M81 130 L68 133 L68 172 L79 171 Q84 150 81 130 Z" {...st("quads")} strokeWidth="0.8" />
      <ellipse cx="46" cy="177" rx="6" ry="4" fill="#3F3F46" />
      <ellipse cx="74" cy="177" rx="6" ry="4" fill="#3F3F46" />
      <path d="M40 183 L52 183 L49 216 L43 216 Q38 199 40 183 Z" {...st("calves")} strokeWidth="0.8" />
      <path d="M80 183 L68 183 L71 216 L77 216 Q82 199 80 183 Z" {...st("calves")} strokeWidth="0.8" />
      <ellipse cx="45" cy="221" rx="7" ry="3.5" fill="#3F3F46" />
      <ellipse cx="75" cy="221" rx="7" ry="3.5" fill="#3F3F46" />
    </svg>
  );
}

function BodyBackSvg({
  st,
  className,
}: {
  st: (m: MuscleGroup) => { fill: string; fillOpacity: number; stroke: string };
  className?: string;
}) {
  return (
    <svg viewBox="0 0 120 230" className={className} aria-label="Back anatomy muscle map">
      <circle cx="60" cy="20" r="11" fill="#3F3F46" stroke="rgba(255,255,255,0.06)" strokeWidth="0.8" />
      <rect x="54" y="30" width="12" height="9" rx="3" fill="#3F3F46" />
      <path d="M43 40 L60 33 L77 40 L66 56 L54 56 Z" {...st("traps")} strokeWidth="0.8" />
      <ellipse cx="32" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />
      <ellipse cx="88" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />
      <path d="M42 50 L54 57 L66 57 L78 50 L74 72 L46 72 Z" {...st("upper_back")} strokeWidth="0.8" />
      <path d="M39 62 L46 72 L48 96 L40 94 Q36 78 39 62 Z" {...st("lats")} strokeWidth="0.8" />
      <path d="M81 62 L74 72 L72 96 L80 94 Q84 78 81 62 Z" {...st("lats")} strokeWidth="0.8" />
      <path d="M23 62 Q19 76 23 89 L32 88 Q35 75 33 61 Z" {...st("triceps")} strokeWidth="0.8" />
      <path d="M97 62 Q101 76 97 89 L88 88 Q85 75 87 61 Z" {...st("triceps")} strokeWidth="0.8" />
      <path d="M22 92 L15 123 L23 125 L31 92 Z" {...st("forearms")} strokeWidth="0.8" />
      <path d="M98 92 L105 123 L97 125 L89 92 Z" {...st("forearms")} strokeWidth="0.8" />
      <ellipse cx="18" cy="130" rx="4.5" ry="6" fill="#3F3F46" />
      <ellipse cx="102" cy="130" rx="4.5" ry="6" fill="#3F3F46" />
      <path d="M48 75 L72 75 L71 108 L49 108 Z" {...st("lower_back")} strokeWidth="0.8" />
      <path d="M40 109 L60 111 L60 135 Q45 137 39 124 Z" {...st("glutes")} strokeWidth="0.8" />
      <path d="M80 109 L60 111 L60 135 Q75 137 81 124 Z" {...st("glutes")} strokeWidth="0.8" />
      <path d="M40 135 L56 136 L54 173 L41 172 Q37 154 40 135 Z" {...st("hamstrings")} strokeWidth="0.8" />
      <path d="M80 135 L64 136 L66 173 L79 172 Q83 154 80 135 Z" {...st("hamstrings")} strokeWidth="0.8" />
      <ellipse cx="46" cy="177" rx="6" ry="3.5" fill="#3F3F46" />
      <ellipse cx="74" cy="177" rx="6" ry="3.5" fill="#3F3F46" />
      <path d="M39 183 L53 183 L50 216 L43 216 Q37 199 39 183 Z" {...st("calves")} strokeWidth="0.8" />
      <path d="M81 183 L67 183 L70 216 L77 216 Q83 199 81 183 Z" {...st("calves")} strokeWidth="0.8" />
      <ellipse cx="45" cy="221" rx="7" ry="3.5" fill="#3F3F46" />
      <ellipse cx="75" cy="221" rx="7" ry="3.5" fill="#3F3F46" />
    </svg>
  );
}

export function MiniMuscleSilhouette({
  activeMuscles,
  className,
}: {
  activeMuscles: Partial<Record<MuscleGroup, number>>;
  className?: string;
}) {
  const maxActive = Math.max(
    1,
    ...Object.values(activeMuscles).filter((v): v is number => typeof v === "number")
  );
  const st = (m: MuscleGroup) => getMuscleStyle(m, undefined, new Set(), activeMuscles, maxActive);

  return (
    <div className={cn("inline-flex items-center gap-0.5", className)}>
      <BodyFrontSvg st={st} className="h-10 w-5.5" />
      <BodyBackSvg st={st} className="h-10 w-5.5" />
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
  const secSet = new Set<MuscleGroup>(secondaryMuscles);
  const maxActive = activeMuscles
    ? Math.max(
        1,
        ...Object.values(activeMuscles).filter((v): v is number => typeof v === "number")
      )
    : 1;
  const st = (m: MuscleGroup) =>
    getMuscleStyle(m, primaryMuscle, secSet, activeMuscles, maxActive);

  const visibleSecondary = secondaryMuscles.filter(
    (m) => m !== primaryMuscle && ALL_BODY_MUSCLES.includes(m)
  );

  const activeList = activeMuscles
    ? (Object.entries(activeMuscles) as Array<[MuscleGroup, number]>)
        .filter(([, count]) => count > 0)
        .sort((a, b) => b[1] - a[1])
    : [];

  return (
    <div
      className={cn(
        !frameless && "rounded-xl bg-[#0C0C0E] border border-white/[0.06] p-3",
        className
      )}
    >
      <div
        className={cn(
          "grid grid-cols-2 gap-4 items-center",
          compact ? "max-w-[260px] mx-auto" : "max-w-[360px] mx-auto"
        )}
      >
        {/* Front View */}
        <div className="flex flex-col items-center">
          <BodyFrontSvg st={st} className={cn("w-full", compact ? "max-h-36" : "max-h-56")} />
          {!hideLegend && (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73] mt-1">
              Front
            </span>
          )}
        </div>

        {/* Back View */}
        <div className="flex flex-col items-center">
          <BodyBackSvg st={st} className={cn("w-full", compact ? "max-h-36" : "max-h-56")} />
          {!hideLegend && (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73] mt-1">
              Back
            </span>
          )}
        </div>
      </div>

      {/* Legend */}
      {!hideLegend && (
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px]">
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
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#389BFF]/45 border border-[#389BFF]/60" />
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
