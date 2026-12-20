import { MUSCLE_GROUP_LABELS, type MuscleGroup } from "@anvil/shared";
import { cn } from "../ui/primitives";

interface MuscleMapProps {
  primaryMuscle: MuscleGroup;
  secondaryMuscles?: MuscleGroup[];
  className?: string;
  compact?: boolean;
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
  primary: MuscleGroup,
  secondary: Set<MuscleGroup>
): { fill: string; fillOpacity: number; stroke: string } {
  if (primary === "full_body") {
    return { fill: "#1780EA", fillOpacity: 0.78, stroke: "#60A5FA" };
  }
  if (primary === "cardio" && (muscle === "quads" || muscle === "hamstrings" || muscle === "calves" || muscle === "glutes")) {
    return { fill: "#1780EA", fillOpacity: 0.78, stroke: "#60A5FA" };
  }
  if (muscle === primary) {
    return { fill: "#1780EA", fillOpacity: 1, stroke: "#93C5FD" };
  }
  if (secondary.has(muscle)) {
    return { fill: "#60A5FA", fillOpacity: 0.45, stroke: "#60A5FA" };
  }
  return { fill: "#1E2633", fillOpacity: 1, stroke: "rgba(255,255,255,0.08)" };
}

export function MuscleMap({
  primaryMuscle,
  secondaryMuscles = [],
  className,
  compact = false,
}: MuscleMapProps) {
  const secSet = new Set<MuscleGroup>(secondaryMuscles);
  const st = (m: MuscleGroup) => getMuscleStyle(m, primaryMuscle, secSet);

  const visibleSecondary = secondaryMuscles.filter(
    (m) => m !== primaryMuscle && ALL_BODY_MUSCLES.includes(m)
  );

  return (
    <div
      className={cn(
        "rounded-xl bg-[#0B0E14] border border-white/[0.06] p-3",
        className
      )}
    >
      <div className={cn("grid grid-cols-2 gap-3 items-center", compact ? "max-w-[260px] mx-auto" : "max-w-[360px] mx-auto")}>
        {/* Front View */}
        <div className="flex flex-col items-center">
          <svg
            viewBox="0 0 120 230"
            className={cn("w-full", compact ? "max-h-36" : "max-h-52")}
            aria-label="Front anatomy muscle map"
          >
            {/* Head & Neck */}
            <circle cx="60" cy="20" r="11" fill="#18202C" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
            <rect x="54" y="30" width="12" height="9" rx="3" fill="#18202C" />

            {/* Traps (Front) */}
            <path d="M40 42 L54 34 L54 44 L40 47 Z" {...st("traps")} strokeWidth="0.8" />
            <path d="M80 42 L66 34 L66 44 L80 47 Z" {...st("traps")} strokeWidth="0.8" />

            {/* Shoulders (Front Delts) */}
            <ellipse cx="32" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />
            <ellipse cx="88" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />

            {/* Chest (Pecs) */}
            <path d="M41 47 Q60 44 60 54 L60 72 Q46 73 39 65 Z" {...st("chest")} strokeWidth="0.8" />
            <path d="M79 47 Q60 44 60 54 L60 72 Q74 73 81 65 Z" {...st("chest")} strokeWidth="0.8" />

            {/* Biceps */}
            <path d="M23 62 Q19 76 23 89 L32 88 Q35 75 33 61 Z" {...st("biceps")} strokeWidth="0.8" />
            <path d="M97 62 Q101 76 97 89 L88 88 Q85 75 87 61 Z" {...st("biceps")} strokeWidth="0.8" />

            {/* Forearms */}
            <path d="M22 92 L15 123 L23 125 L31 92 Z" {...st("forearms")} strokeWidth="0.8" />
            <path d="M98 92 L105 123 L97 125 L89 92 Z" {...st("forearms")} strokeWidth="0.8" />
            <ellipse cx="18" cy="130" rx="4.5" ry="6" fill="#18202C" />
            <ellipse cx="102" cy="130" rx="4.5" ry="6" fill="#18202C" />

            {/* Abs (Rectus Abdominis) */}
            <rect x="49" y="74" width="22" height="11" rx="3" {...st("abs")} strokeWidth="0.8" />
            <rect x="49" y="87" width="22" height="11" rx="3" {...st("abs")} strokeWidth="0.8" />
            <rect x="50" y="100" width="20" height="14" rx="4" {...st("abs")} strokeWidth="0.8" />

            {/* Obliques */}
            <path d="M40 69 L48 74 L48 111 L41 106 Q38 88 40 69 Z" {...st("obliques")} strokeWidth="0.8" />
            <path d="M80 69 L72 74 L72 111 L79 106 Q82 88 80 69 Z" {...st("obliques")} strokeWidth="0.8" />

            {/* Pelvis center */}
            <path d="M45 116 L75 116 L67 132 L53 132 Z" fill="#18202C" stroke="rgba(255,255,255,0.08)" strokeWidth="0.8" />

            {/* Abductors (outer hip) */}
            <path d="M38 113 L45 118 L43 138 L37 131 Z" {...st("abductors")} strokeWidth="0.8" />
            <path d="M82 113 L75 118 L77 138 L83 131 Z" {...st("abductors")} strokeWidth="0.8" />

            {/* Adductors (inner thigh) */}
            <path d="M53 133 L58 133 L56 164 L49 156 Z" {...st("adductors")} strokeWidth="0.8" />
            <path d="M67 133 L62 133 L64 164 L71 156 Z" {...st("adductors")} strokeWidth="0.8" />

            {/* Quads */}
            <path d="M39 130 L52 133 L52 172 L41 171 Q36 150 39 130 Z" {...st("quads")} strokeWidth="0.8" />
            <path d="M81 130 L68 133 L68 172 L79 171 Q84 150 81 130 Z" {...st("quads")} strokeWidth="0.8" />

            {/* Knees */}
            <ellipse cx="46" cy="177" rx="6" ry="4" fill="#18202C" />
            <ellipse cx="74" cy="177" rx="6" ry="4" fill="#18202C" />

            {/* Calves / Shins */}
            <path d="M40 183 L52 183 L49 216 L43 216 Q38 199 40 183 Z" {...st("calves")} strokeWidth="0.8" />
            <path d="M80 183 L68 183 L71 216 L77 216 Q82 199 80 183 Z" {...st("calves")} strokeWidth="0.8" />

            {/* Feet */}
            <ellipse cx="45" cy="221" rx="7" ry="3.5" fill="#18202C" />
            <ellipse cx="75" cy="221" rx="7" ry="3.5" fill="#18202C" />
          </svg>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280] mt-1">
            Front
          </span>
        </div>

        {/* Back View */}
        <div className="flex flex-col items-center">
          <svg
            viewBox="0 0 120 230"
            className={cn("w-full", compact ? "max-h-36" : "max-h-52")}
            aria-label="Back anatomy muscle map"
          >
            {/* Head & Neck */}
            <circle cx="60" cy="20" r="11" fill="#18202C" stroke="rgba(255,255,255,0.1)" strokeWidth="1" />
            <rect x="54" y="30" width="12" height="9" rx="3" fill="#18202C" />

            {/* Traps */}
            <path d="M43 40 L60 33 L77 40 L66 56 L54 56 Z" {...st("traps")} strokeWidth="0.8" />

            {/* Rear Shoulders */}
            <ellipse cx="32" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />
            <ellipse cx="88" cy="52" rx="10" ry="9" {...st("shoulders")} strokeWidth="0.8" />

            {/* Upper Back (Rhomboids / Rear Thoracic) */}
            <path d="M42 50 L54 57 L66 57 L78 50 L74 72 L46 72 Z" {...st("upper_back")} strokeWidth="0.8" />

            {/* Lats */}
            <path d="M39 62 L46 72 L48 96 L40 94 Q36 78 39 62 Z" {...st("lats")} strokeWidth="0.8" />
            <path d="M81 62 L74 72 L72 96 L80 94 Q84 78 81 62 Z" {...st("lats")} strokeWidth="0.8" />

            {/* Triceps */}
            <path d="M23 62 Q19 76 23 89 L32 88 Q35 75 33 61 Z" {...st("triceps")} strokeWidth="0.8" />
            <path d="M97 62 Q101 76 97 89 L88 88 Q85 75 87 61 Z" {...st("triceps")} strokeWidth="0.8" />

            {/* Forearms */}
            <path d="M22 92 L15 123 L23 125 L31 92 Z" {...st("forearms")} strokeWidth="0.8" />
            <path d="M98 92 L105 123 L97 125 L89 92 Z" {...st("forearms")} strokeWidth="0.8" />
            <ellipse cx="18" cy="130" rx="4.5" ry="6" fill="#18202C" />
            <ellipse cx="102" cy="130" rx="4.5" ry="6" fill="#18202C" />

            {/* Lower Back (Erectors) */}
            <path d="M48 75 L72 75 L71 108 L49 108 Z" {...st("lower_back")} strokeWidth="0.8" />

            {/* Glutes */}
            <path d="M40 109 L60 111 L60 135 Q45 137 39 124 Z" {...st("glutes")} strokeWidth="0.8" />
            <path d="M80 109 L60 111 L60 135 Q75 137 81 124 Z" {...st("glutes")} strokeWidth="0.8" />

            {/* Hamstrings */}
            <path d="M40 135 L56 136 L54 173 L41 172 Q37 154 40 135 Z" {...st("hamstrings")} strokeWidth="0.8" />
            <path d="M80 135 L64 136 L66 173 L79 172 Q83 154 80 135 Z" {...st("hamstrings")} strokeWidth="0.8" />

            {/* Back of knees */}
            <ellipse cx="46" cy="177" rx="6" ry="3.5" fill="#18202C" />
            <ellipse cx="74" cy="177" rx="6" ry="3.5" fill="#18202C" />

            {/* Calves */}
            <path d="M39 183 L53 183 L50 216 L43 216 Q37 199 39 183 Z" {...st("calves")} strokeWidth="0.8" />
            <path d="M81 183 L67 183 L70 216 L77 216 Q83 199 81 183 Z" {...st("calves")} strokeWidth="0.8" />

            {/* Feet */}
            <ellipse cx="45" cy="221" rx="7" ry="3.5" fill="#18202C" />
            <ellipse cx="75" cy="221" rx="7" ry="3.5" fill="#18202C" />
          </svg>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280] mt-1">
            Back
          </span>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px]">
        <span className="inline-flex items-center gap-1.5 text-[#E5E7EB]">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#1780EA]" />
          Primary: <strong>{MUSCLE_GROUP_LABELS[primaryMuscle]}</strong>
        </span>
        {visibleSecondary.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-[#9CA3AF]">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#60A5FA]/45 border border-[#60A5FA]/60" />
            Secondary: {visibleSecondary.map((m) => MUSCLE_GROUP_LABELS[m]).join(", ")}
          </span>
        )}
      </div>
    </div>
  );
}
