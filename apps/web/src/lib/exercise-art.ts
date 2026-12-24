/**
 * Exercise illustrations: "Exercise data by RepDB" (repdb.co), free-tier licence v1.0.
 * The images are fetched at build time by scripts/fetch-exercise-art.mjs into public/exercise-art
 * and are not stored in this repository. Each exercise has a start and a peak still (crossfaded
 * here) or a single "main" still for holds.
 */
import artMap from "./exercise-art-map.json";

const SLUGS = artMap.slugs as Record<string, string>;
const FRAMES = artMap.frames as Record<string, 1 | 2>;

const slugify = (name: string) =>
  name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** RepDB exercise id for one of our exercises, from its slug or (for custom/imported ones) its name. */
export function exerciseArtFolder(ex: { slug?: string | null; name: string }): string | null {
  if (ex.slug && SLUGS[ex.slug]) return SLUGS[ex.slug];
  const n = slugify(ex.name);
  if (SLUGS[n]) return SLUGS[n];
  return FRAMES[n] ? n : null;
}

/** Still frames for one repetition, in order: [start, peak], or [main] for holds. */
export function exerciseArtFrames(id: string): string[] {
  const base = import.meta.env.BASE_URL ?? "/";
  const names = FRAMES[id] === 1 ? ["main"] : ["start", "peak"];
  return names.map((n) => `${base}exercise-art/${id}/${n}.webp`);
}

export const ART_IDS = Object.keys(FRAMES);
