/**
 * Maps names from other apps (e.g. Hevy: "Bench Press (Barbell)") onto exercises that already exist
 * in the library ("Barbell Bench Press") so imports reuse them instead of creating custom copies.
 */

const EQUIPMENT_WORDS: Record<string, string> = {
  barbell: "barbell",
  dumbbell: "dumbbell",
  dumbbells: "dumbbell",
  machine: "machine",
  cable: "cable",
  "smith machine": "smith machine",
  kettlebell: "kettlebell",
  band: "band",
  "resistance band": "band",
  weighted: "weighted",
  assisted: "assisted",
  "ez bar": "ez bar",
  "ez-bar": "ez bar",
  "trap bar": "trap bar",
  plate: "plate",
};

export function normalizeExerciseName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\b(\w+?)s\b/g, (m, w: string) => (w.length > 3 ? w : m)); // crude plural folding
}

function tokenKey(s: string): string {
  return normalizeExerciseName(s)
    .split(" ")
    .filter((t) => t && t !== "the" && t !== "with")
    .sort()
    .join(" ");
}

/** "Bench Press (Barbell)" -> candidate names */
function candidates(title: string): string[] {
  const out = new Set<string>();
  const m = title.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  const base = (m ? m[1] : title).trim();
  const paren = m ? m[2].trim() : "";
  out.add(title);
  out.add(base);
  if (paren) {
    const eq = EQUIPMENT_WORDS[paren.toLowerCase()] ?? paren.toLowerCase();
    out.add(`${eq} ${base}`);
    out.add(`${base} ${eq}`);
    if (/^(bodyweight|body weight|none)$/i.test(paren)) out.add(base);
  }
  return [...out];
}

export interface MatchableExercise {
  id: string;
  name: string;
  slug?: string | null;
}

export function buildExerciseMatcher<T extends MatchableExercise>(list: T[]) {
  const exact = new Map<string, T>();
  const norm = new Map<string, T>();
  const tokens = new Map<string, T | null>(); // null = ambiguous
  for (const e of list) {
    exact.set(e.name.trim().toLowerCase(), e);
    norm.set(normalizeExerciseName(e.name), e);
    const k = tokenKey(e.name);
    tokens.set(k, tokens.has(k) ? null : e);
  }
  return function match(title: string): T | null {
    const lower = title.trim().toLowerCase();
    const hit = exact.get(lower);
    if (hit) return hit;
    for (const c of candidates(title)) {
      const n = norm.get(normalizeExerciseName(c));
      if (n) return n;
    }
    for (const c of candidates(title)) {
      const t = tokens.get(tokenKey(c));
      if (t) return t;
    }
    return null;
  };
}
