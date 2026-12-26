import { workoutTime } from "./local-day";
import { formatDuration, formatWeight, type MuscleGroup, type PrRecordType } from "@anvil/shared";
import type { SocialPost, Workout } from "./types";

export interface ShareCardData {
  title: string;
  subtitle: string;
  time: string;
  /** Null when nothing was lifted, such as a run. */
  volume: { value: string; unit: string } | null;
  sets: number;
  exercises: Array<{ name: string; detail: string; sets: number; best: string; record: string | null }>;
  /** Working sets per muscle, for the body map. */
  muscles: Partial<Record<MuscleGroup, number>>;
  prs: number;
  /** Every single record, for the records card. */
  records: Array<{ exercise: string; label: string }>;
  volumeKg: number;
  unit: "kg" | "lb";
  heart: { avg: number | null; max: number | null; kcal: number | null; bpm: number[] } | null;
  handle?: string;
}

type AnySet = {
  set_type: string;
  weight_kg: number | null;
  reps: number | null;
  distance_km?: number | null;
  duration_seconds?: number | null;
  is_completed?: boolean;
};

/**
 * Working sets, grouped by load: "70 kg × 10, 10, 9, 8 · 65 kg × 10". Warm-ups are left out.
 */
export function setsSummary(sets: AnySet[] | undefined, unit: "kg" | "lb"): string {
  const work = (sets ?? []).filter((s) => s.set_type !== "warmup" && (s.is_completed ?? true));
  const groups: Array<{ head: string; reps: string[] }> = [];
  for (const s of work) {
    let head = "";
    let rep = "";
    if (s.distance_km != null) {
      head = "";
      rep = `${s.distance_km} km${s.duration_seconds ? ` in ${formatDuration(s.duration_seconds)}` : ""}`;
    } else if ((s.reps ?? 0) > 0) {
      head = s.weight_kg ? `${formatWeight(s.weight_kg, unit)} ${unit} × ` : "";
      rep = String(s.reps);
    } else if (s.duration_seconds) {
      rep = formatDuration(s.duration_seconds);
    } else continue;
    const last = groups[groups.length - 1];
    if (last && last.head === head && head !== "") last.reps.push(rep);
    else groups.push({ head, reps: [rep] });
  }
  return groups.map((g) => `${g.head}${g.reps.join(", ")}`).join("  ·  ");
}

/** The heaviest working set, such as "100 kg × 6". */
export function bestSet(sets: AnySet[] | undefined, unit: "kg" | "lb"): string {
  const work = (sets ?? []).filter((s) => s.set_type !== "warmup" && (s.is_completed ?? true));
  const best = work.reduce<AnySet | null>((top, s) => {
    const rank = (x: AnySet) => (x.weight_kg ?? 0) * 1000 + (x.reps ?? 0) + (x.distance_km ?? 0) + (x.duration_seconds ?? 0) / 1e6;
    return !top || rank(s) > rank(top) ? s : top;
  }, null);
  if (!best) return "";
  if (best.distance_km != null) return `${best.distance_km} km`;
  return setsSummary([best], unit);
}

const workingSets = (sets: AnySet[] | undefined) =>
  (sets ?? []).filter((s) => s.set_type !== "warmup" && (s.is_completed ?? true)).length;

function volumeOf(kg: number, unit: "kg" | "lb"): ShareCardData["volume"] {
  return kg > 0 ? { value: Math.round(formatWeight(kg, unit)).toLocaleString(), unit } : null;
}

const RECORD_LABELS: Array<[PrRecordType, string]> = [
  ["best_1rm", "1RM"],
  ["heaviest_weight", "Heaviest"],
  ["best_set_volume", "Set volume"],
  ["best_session_volume", "Volume"],
];

const recordLabel = (label: string, value: number, unit: "kg" | "lb") =>
  `${label} ${(Math.round(formatWeight(value, unit) * 10) / 10).toLocaleString()} ${unit}`;

type AnyRecord = { record_type: PrRecordType; value: number };

/** The most telling record of an exercise, such as "1RM 120 kg". */
export function topRecord(prs: AnyRecord[], unit: "kg" | "lb"): string | null {
  for (const [type, label] of RECORD_LABELS) {
    const pr = prs.find((p) => p.record_type === type);
    if (pr) return recordLabel(label, pr.value, unit);
  }
  return null;
}

/** All records of one exercise, best of each kind. */
function recordsOf(exercise: string, prs: AnyRecord[], unit: "kg" | "lb"): ShareCardData["records"] {
  return RECORD_LABELS.flatMap(([type, label]) => {
    const values = prs.filter((p) => p.record_type === type).map((p) => p.value);
    return values.length > 0 ? [{ exercise, label: recordLabel(label, Math.max(...values), unit) }] : [];
  });
}

function heartOf(w: {
  avg_heart_rate_bpm?: number | null;
  max_heart_rate_bpm?: number | null;
  active_calories_kcal?: number | null;
  heart_rate_samples?: Array<{ bpm: number }> | null;
}): ShareCardData["heart"] {
  const bpm = (w.heart_rate_samples ?? []).map((s) => s.bpm).filter((b) => b > 0);
  if (bpm.length < 8) return null;
  return {
    avg: w.avg_heart_rate_bpm ?? Math.round(bpm.reduce((a, b) => a + b, 0) / bpm.length),
    max: w.max_heart_rate_bpm ?? Math.max(...bpm),
    kcal: w.active_calories_kcal ? Math.round(w.active_calories_kcal) : null,
    bpm,
  };
}

function musclesOf(list: Array<{ muscle: string; sets: number }>): ShareCardData["muscles"] {
  const out: ShareCardData["muscles"] = {};
  for (const { muscle, sets } of list) out[muscle as MuscleGroup] = (out[muscle as MuscleGroup] ?? 0) + sets;
  return out;
}

export function cardFromWorkout(w: Workout, unit: "kg" | "lb"): ShareCardData {
  return {
    title: w.title,
    subtitle: workoutTime(w.end_time ?? w.start_time, w, { weekday: "long", day: "numeric", month: "long" }),
    time: formatDuration(w.duration_seconds),
    volume: volumeOf(w.total_volume_kg, unit),
    sets: w.total_sets,
    exercises: w.exercises.map((e) => ({
      name: e.exercise_name,
      detail: setsSummary(e.sets, unit),
      best: bestSet(e.sets, unit),
      sets: workingSets(e.sets),
      record: topRecord(w.personal_records.filter((p) => p.exercise_id === e.exercise_id), unit),
    })),
    muscles: musclesOf(w.exercises.map((e) => ({ muscle: e.primary_muscle, sets: workingSets(e.sets) }))),
    prs: w.personal_records.length,
    records: [...new Set(w.personal_records.map((p) => p.exercise_id))].flatMap((id) => {
      const own = w.personal_records.filter((p) => p.exercise_id === id);
      const name = w.exercises.find((e) => e.exercise_id === id)?.exercise_name ?? own[0].exercise_name ?? "Exercise";
      return recordsOf(name, own, unit);
    }),
    volumeKg: w.total_volume_kg,
    unit,
    heart: heartOf(w),
  };
}

export function cardFromPost(title: string, w: NonNullable<SocialPost["workout"]>, unit: "kg" | "lb", handle?: string): ShareCardData {
  const date = w.start_time ? new Date(w.start_time).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) : "";
  return {
    title,
    subtitle: handle ? `by ${handle}` : date,
    time: formatDuration(w.duration_seconds),
    volume: volumeOf(w.total_volume_kg, unit),
    sets: w.total_sets,
    exercises: w.exercises.map((e) => ({
      name: e.name,
      detail: setsSummary(e.sets, unit) || `${e.sets_count} sets`,
      best: bestSet(e.sets, unit),
      sets: workingSets(e.sets) || e.sets_count,
      record: topRecord([...(e.prs ?? []), ...(e.sets ?? []).flatMap((s) => s.prs ?? [])], unit),
    })),
    muscles: musclesOf(w.exercises.map((e) => ({ muscle: e.primary_muscle, sets: workingSets(e.sets) || e.sets_count }))),
    prs: w.pr_count,
    records: w.exercises.flatMap((e) =>
      recordsOf(e.name, [...(e.prs ?? []), ...(e.sets ?? []).flatMap((s) => s.prs ?? [])], unit)
    ),
    volumeKg: w.total_volume_kg,
    unit,
    heart: heartOf(w),
    handle,
  };
}

/** The workout as plain text, for a chat message. */
export function shareText(d: ShareCardData): string {
  const stats = [d.time, d.volume && `${d.volume.value} ${d.volume.unit}`, `${d.sets} set${d.sets === 1 ? "" : "s"}`, d.prs > 0 && `${d.prs} PR${d.prs === 1 ? "" : "s"}`];
  return [
    d.title,
    stats.filter(Boolean).join(" · "),
    "",
    ...d.exercises.map((e) => `${e.name}: ${e.detail}${e.record ? ` (PR: ${e.record})` : ""}`),
  ].join("\n").trim();
}

/** Uses the native share sheet when it accepts files, otherwise returns false so the caller can offer a download. */
export async function shareImage(blob: Blob, filename: string, text: string): Promise<boolean> {
  const file = new File([blob], filename, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text });
      return true;
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") return true;
    }
  }
  return false;
}
