import { useId } from "react";
import { RANK_LABELS, RANK_TIERS, type RankTier } from "@anvil/shared";
import { cn } from "./primitives";

interface Palette {
  hi: string;
  mid: string;
  lo: string;
  rim: string;
  glow: string;
  gem: string;
}

const PALETTES: Record<RankTier, Palette> = {
  bronze: { hi: "#f0b27a", mid: "#b8733a", lo: "#6b3a17", rim: "#e39c5e", glow: "#c97a3c", gem: "#ffd9b0" },
  silver: { hi: "#f4f6f8", mid: "#aab4be", lo: "#5d6872", rim: "#dde3e8", glow: "#b9c4cf", gem: "#ffffff" },
  gold: { hi: "#fff1a8", mid: "#e6b422", lo: "#8a5f0a", rim: "#ffd84d", glow: "#f2c230", gem: "#fffbe0" },
  platinum: { hi: "#d8fbf7", mid: "#5fd1c6", lo: "#1f6e72", rim: "#9ef0e6", glow: "#4fd8cb", gem: "#ffffff" },
  diamond: { hi: "#d6e9ff", mid: "#5c9dff", lo: "#243f9e", rim: "#9cc6ff", glow: "#4f8dff", gem: "#ffffff" },
  champion: { hi: "#ffe3f4", mid: "#c04bff", lo: "#4a1480", rim: "#ff7be0", glow: "#c04bff", gem: "#fff4a8" },
};

/**
 * Game-style rank emblem: faceted shield, stacked chevrons (one more per tier),
 * metallic gradients. Champion gets wings, a crown gem and an animated glow.
 */
export function RankBadge({
  tier,
  size = 64,
  label,
  className,
  idSeed,
}: {
  /** Override the SVG id prefix (only needed when rendering several badges to static markup) */
  idSeed?: string;
  tier: RankTier | null;
  size?: number;
  /** Short text on the ribbon, e.g. "SQ" */
  label?: string;
  className?: string;
}) {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const uid = idSeed ?? reactId;
  if (!tier) {
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" className={className} role="img" aria-label="Unranked">
        <path d="M50 8 86 22v28c0 22-15 36-36 44C29 86 14 72 14 50V22Z" fill="#1b1916" stroke="#3a3631" strokeWidth="3" strokeDasharray="5 4" />
        <text x="50" y="58" textAnchor="middle" fontSize="26" fontWeight="800" fill="#4a453f">?</text>
      </svg>
    );
  }
  const idx = RANK_TIERS.indexOf(tier);
  const p = PALETTES[tier];
  const chevrons = Math.min(idx + 1, 6);
  const champion = tier === "champion";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={cn(champion && "rank-champion", className)}
      role="img"
      aria-label={`${RANK_LABELS[tier]} rank`}
      style={{ filter: `drop-shadow(0 0 ${champion ? 7 : 3}px ${p.glow}${champion ? "cc" : "66"})` }}
    >
      <defs>
        <linearGradient id={`${uid}m`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor={p.hi} />
          <stop offset="0.45" stopColor={p.mid} />
          <stop offset="1" stopColor={p.lo} />
        </linearGradient>
        <linearGradient id={`${uid}d`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.lo} />
          <stop offset="1" stopColor="#14110f" />
        </linearGradient>
        <linearGradient id={`${uid}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${uid}c`}>
          <path d="M50 12 82 25v25c0 19-13 31-32 38C31 81 18 69 18 50V25Z" />
        </clipPath>
      </defs>

      {/* Wings (Diamond gets small ones, Champion full) */}
      {idx >= 4 && (
        <g fill={`url(#${uid}m)`} stroke={p.rim} strokeWidth="1">
          <path d="M16 34 2 26l6 12-8 6 10 4-4 10 14-6Z" />
          <path d="M84 34 98 26l-6 12 8 6-10 4 4 10-14-6Z" />
          {champion && (
            <>
              <path d="M14 52 0 52l8 8-6 8 12-2Z" opacity="0.85" />
              <path d="M86 52 100 52l-8 8 6 8-12-2Z" opacity="0.85" />
            </>
          )}
        </g>
      )}

      {/* Shield body */}
      <path d="M50 6 88 21v30c0 23-16 38-38 46C28 89 12 74 12 51V21Z" fill={`url(#${uid}d)`} stroke={p.rim} strokeWidth="2.5" />
      <path d="M50 12 82 25v25c0 19-13 31-32 38C31 81 18 69 18 50V25Z" fill={`url(#${uid}m)`} />
      {/* Facets */}
      <g clipPath={`url(#${uid}c)`}>
        <path d="M50 12 82 25v25L50 40Z" fill="#fff" opacity="0.14" />
        <path d="M50 40 18 50V25L50 12Z" fill="#000" opacity="0.12" />
        <path d="M18 50 50 40 82 50C82 69 69 81 50 88 31 81 18 69 18 50Z" fill="#000" opacity="0.18" />
        <rect x="-40" y="0" width="30" height="100" fill={`url(#${uid}s)`} transform="skewX(-20)" className={champion ? "rank-shine" : undefined} />
      </g>
      <path d="M50 12 82 25v25c0 19-13 31-32 38C31 81 18 69 18 50V25Z" fill="none" stroke="#000" strokeOpacity="0.35" strokeWidth="1.5" />

      {/* Chevrons */}
      <g fill="none" stroke={p.gem} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" style={{ filter: "drop-shadow(0 1.5px 0 rgba(0,0,0,.45))" }}>
        {Array.from({ length: chevrons }).map((_, i) => {
          const gap = chevrons > 4 ? 7 : 9;
          const y = 66 - i * gap;
          return <path key={i} d={`M35 ${y} 50 ${y - 10} 65 ${y}`} />;
        })}
      </g>

      {/* Crown gem */}
      {idx >= 3 && (
        <path d="M50 2 57 11 50 18 43 11Z" fill={p.gem} stroke={p.rim} strokeWidth="1.5" />
      )}

      {label && (
        <g>
          <path d="M30 80h40l-4 11H34Z" fill="#14110f" stroke={p.rim} strokeWidth="1.5" />
          <text x="50" y="89" textAnchor="middle" fontSize="9" fontWeight="800" letterSpacing="1" fill={p.hi}>
            {label}
          </text>
        </g>
      )}
    </svg>
  );
}
