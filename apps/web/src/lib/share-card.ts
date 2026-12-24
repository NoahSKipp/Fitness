import { formatDuration, formatWeight, type MuscleGroup, type PrRecordType } from "@anvil/shared";
import { accentShades, getAppearance } from "./appearance";
import { bodyImages } from "./share-body";
import type { SocialPost, Workout } from "./types";

export interface ShareCardData {
  title: string;
  subtitle: string;
  time: string;
  /** Null when nothing was lifted, such as a run. */
  volume: { value: string; unit: string } | null;
  sets: number;
  exercises: Array<{ name: string; detail: string; sets: number; record: string | null }>;
  /** Working sets per muscle, for the body map. */
  muscles: Partial<Record<MuscleGroup, number>>;
  prs: number;
  handle?: string;
}

const STRIKE = "M192 178 H382 C387 178 390 181 390 186 V202 H178 L187 183 C188 180 189.500 178 192 178 Z";
const BODY =
  "M178 212 H390 V236 C390 241 387 244 382 246 L346 254 C336 256 330 264 332 274 C335 292 346 310 368 320 C372 322 374 326 374 330 V342 C374 345 371 348 368 348 H306 C303 348 301 346 300 343 C296 330 284 321 269 321 C254 321 242 330 238 343 C237 346 235 348 232 348 H170 C167 348 164 345 164 342 V330 C164 326 166 322 170 320 C192 310 203 292 206 274 C208 262 201 255 189 253 C158 249 128 241 112 232 C108 229.500 109 223 114 221.500 L178 212 Z";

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

/** The most telling record of an exercise, such as "1RM 120 kg". */
export function topRecord(prs: Array<{ record_type: PrRecordType; value: number }>, unit: "kg" | "lb"): string | null {
  for (const [type, label] of RECORD_LABELS) {
    const pr = prs.find((p) => p.record_type === type);
    if (pr) return `${label} ${(Math.round(formatWeight(pr.value, unit) * 10) / 10).toLocaleString()} ${unit}`;
  }
  return null;
}

function musclesOf(list: Array<{ muscle: string; sets: number }>): ShareCardData["muscles"] {
  const out: ShareCardData["muscles"] = {};
  for (const { muscle, sets } of list) out[muscle as MuscleGroup] = (out[muscle as MuscleGroup] ?? 0) + sets;
  return out;
}

export function cardFromWorkout(w: Workout, unit: "kg" | "lb"): ShareCardData {
  return {
    title: w.title,
    subtitle: new Date(w.end_time ?? w.start_time).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }),
    time: formatDuration(w.duration_seconds),
    volume: volumeOf(w.total_volume_kg, unit),
    sets: w.total_sets,
    exercises: w.exercises.map((e) => ({
      name: e.exercise_name,
      detail: setsSummary(e.sets, unit),
      sets: workingSets(e.sets),
      record: topRecord(w.personal_records.filter((p) => p.exercise_id === e.exercise_id), unit),
    })),
    muscles: musclesOf(w.exercises.map((e) => ({ muscle: e.primary_muscle, sets: workingSets(e.sets) }))),
    prs: w.personal_records.length,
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
      sets: workingSets(e.sets) || e.sets_count,
      record: topRecord([...(e.prs ?? []), ...(e.sets ?? []).flatMap((s) => s.prs ?? [])], unit),
    })),
    muscles: musclesOf(w.exercises.map((e) => ({ muscle: e.primary_muscle, sets: workingSets(e.sets) || e.sets_count }))),
    prs: w.pr_count,
    handle,
  };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth || !cur) cur = test;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

const DISPLAY = "'Barlow Condensed', 'Figtree Variable', system-ui, sans-serif";
const TEXT = "'Figtree Variable', system-ui, -apple-system, Roboto, sans-serif";
const C = {
  canvas: "#1b2023",
  well: "#15191c",
  surface: "#242a2e",
  raised: "#30383d",
  body: "#434d54",
  ink: "#edefea",
  muted: "#a9b2b4",
  faint: "#929da0",
  gold: "#e8c15a",
};

// Lucide "trophy" outline (ISC licence), 24x24
const TROPHY = [
  "M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978",
  "M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978",
  "M18 9h1.5a1 1 0 0 0 0-5H18",
  "M4 22h16",
  "M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z",
  "M6 9H4.5a1 1 0 0 1 0-5H6",
];

function trophy(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const d of TROPHY) ctx.stroke(new Path2D(d));
  ctx.restore();
}

/** Renders a 1080x1350 (4:5) PNG of a workout in the app's slate, chalk and accent look. */
export async function renderShareCard(d: ShareCardData): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const PAD = 72;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  // Always the dark look, also when the app itself is set to light
  const shades = accentShades({ ...getAppearance(), mode: "dark" });
  const accent = shades.accent;

  const [figures] = await Promise.all([
    bodyImages(d.muscles, { strong: accent, weak: shades.dark, neutral: C.body, line: C.well }).catch(() => []),
    // A canvas does not wait for web fonts by itself
    document.fonts.load(`700 80px 'Barlow Condensed'`, d.title).catch(() => []),
    document.fonts.load(`600 34px 'Figtree Variable'`, d.title).catch(() => []),
  ]);

  ctx.fillStyle = C.canvas;
  ctx.fillRect(0, 0, W, H);

  // Brand row
  const tile = 84;
  ctx.fillStyle = C.raised;
  ctx.beginPath();
  ctx.roundRect(PAD, 64, tile, tile, 20);
  ctx.fill();
  ctx.save();
  ctx.translate(PAD + tile / 2, 64 + tile / 2);
  const k = (tile / 512) * 1.04;
  ctx.scale(k, k);
  ctx.translate(-260, -259);
  ctx.fillStyle = accent;
  ctx.fill(new Path2D(STRIKE));
  ctx.fillStyle = C.ink;
  ctx.fill(new Path2D(BODY));
  ctx.restore();
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.ink;
  ctx.font = `700 52px ${DISPLAY}`;
  ctx.letterSpacing = "7px";
  ctx.fillText("ANVIL", PAD + tile + 24, 124);
  ctx.letterSpacing = "0px";

  if (d.prs > 0) {
    const label = `${d.prs} PR${d.prs > 1 ? "s" : ""}`;
    ctx.font = `700 46px ${DISPLAY}`;
    const w = ctx.measureText(label).width + 38 + 14 + 52;
    const x = W - PAD - w;
    ctx.fillStyle = C.gold;
    ctx.beginPath();
    ctx.roundRect(x, 70, w, 72, 18);
    ctx.fill();
    trophy(ctx, x + 26, 87, 38, C.canvas);
    ctx.fillStyle = C.canvas;
    ctx.fillText(label, x + 26 + 38 + 14, 122);
  }

  // Title, up to two lines
  ctx.fillStyle = C.ink;
  ctx.font = `700 92px ${DISPLAY}`;
  const titleLines = wrap(ctx, d.title, W - PAD * 2, 2);
  let y = 256;
  for (const line of titleLines) {
    ctx.fillText(line, PAD, y);
    y += 90;
  }
  y -= 90;
  if (d.subtitle) {
    y += 52;
    ctx.fillStyle = C.muted;
    ctx.font = `500 34px ${TEXT}`;
    ctx.fillText(fit(ctx, d.subtitle, W - PAD * 2), PAD, y);
  }

  // Trained muscles in front of a weight plate
  const plate = (cx: number, cy: number, radius: number) => {
    const disc = (size: number, fill: string | null, stroke?: string, width = 0) => {
      ctx.beginPath();
      ctx.arc(cx, cy, radius * size, 0, Math.PI * 2);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    };
    disc(0.975, C.well, accent, radius * 0.05);
    disc(0.86, null, C.surface, 4);
    const figH = radius * 1.72;
    figures.forEach((img, i) => {
      const w = figH * (img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0.5);
      ctx.drawImage(img, cx + (i === 0 ? -0.39 : 0.39) * radius - w / 2, cy - figH / 2, w, figH);
    });
  };
  const stat = (name: string, value: string, x: number, baseline: number, size: number) => {
    ctx.fillStyle = C.muted;
    ctx.font = `600 30px ${TEXT}`;
    ctx.fillText(name, x, baseline - size * 0.72 - 16);
    ctx.fillStyle = C.ink;
    ctx.font = `700 ${size}px ${DISPLAY}`;
    ctx.fillText(value, x, baseline);
    return ctx.measureText(value).width;
  };
  // Hero number: volume, or time when nothing was lifted
  const heroName = d.volume ? "Volume" : "Time";
  const heroValue = d.volume ? d.volume.value : d.time;
  const heroUnit = d.volume ? ` ${d.volume.unit}` : "";
  const heroSize = (max: number, room: number) => {
    let size = max;
    const width = () => {
      ctx.font = `700 ${Math.round(size * 0.42)}px ${DISPLAY}`;
      const unit = ctx.measureText(heroUnit).width;
      ctx.font = `700 ${size}px ${DISPLAY}`;
      return ctx.measureText(heroValue).width + unit;
    };
    while (size > 70 && width() > room) size -= 4;
    return size;
  };
  const hero = (baseline: number, size: number) => {
    const w = stat(heroName, heroValue, PAD, baseline, size);
    ctx.font = `700 ${Math.round(size * 0.42)}px ${DISPLAY}`;
    ctx.fillStyle = accent;
    ctx.fillText(heroUnit, PAD + w, baseline);
  };
  const small: Array<[string, string]> = [...(d.volume ? [["Time", d.time] as [string, string]] : []), ["Sets", String(d.sets)]];

  // Exercises: sets, name, what was lifted and the record it broke
  const textX = PAD + 84;
  const rows = (list: ShareCardData["exercises"], top: number, itemH: number) => {
    let at = top;
    for (const e of list) {
      ctx.fillStyle = accent;
      ctx.font = `700 50px ${DISPLAY}`;
      ctx.fillText(`${e.sets}×`, PAD, at + 16);
      let right = W - PAD;
      if (e.record) {
        ctx.font = `700 38px ${DISPLAY}`;
        const w = ctx.measureText(e.record).width;
        ctx.fillStyle = C.gold;
        ctx.fillText(e.record, right - w, at);
        trophy(ctx, right - w - 42, at - 28, 32, C.gold);
        right -= w + 42 + 24;
      }
      ctx.fillStyle = C.ink;
      ctx.font = `600 36px ${TEXT}`;
      ctx.fillText(fit(ctx, e.name, right - textX), textX, at);
      ctx.fillStyle = C.muted;
      ctx.font = `500 28px ${TEXT}`;
      ctx.fillText(fit(ctx, e.detail, W - PAD - textX), textX, at + 38);
      at += itemH;
    }
  };

  const bottom = H - 110;
  let shown = d.exercises.length;
  if (shown <= 2) {
    // Short workout: numbers in one row, the plate takes the space below
    const baseline = y + 226;
    const size = heroSize(170, 500);
    hero(baseline, size);
    let right = W - PAD;
    for (const [name, value] of [...small].reverse()) {
      ctx.font = `600 30px ${TEXT}`;
      const nameW = ctx.measureText(name).width;
      ctx.font = `700 84px ${DISPLAY}`;
      right -= Math.max(nameW, ctx.measureText(value).width);
      stat(name, value, right, baseline, 84);
      right -= 44;
    }
    rows(d.exercises, baseline + 92, 92);
    const top = baseline + 92 + shown * 92;
    const radius = Math.min(330, (bottom + 30 - top) / 2);
    plate(W / 2, (top + bottom + 30) / 2, radius);
  } else {
    const minRow = 80;
    const top = y + 36;
    const rowsWanted = Math.min(shown, 5);
    const blockH = Math.max(340, Math.min(430, bottom - top - 74 - rowsWanted * minRow));
    const radius = blockH / 2;
    plate(W - PAD - radius, top + radius, radius);
    hero(top + blockH * 0.56, heroSize(blockH * 0.45, W - PAD * 2 - blockH - 28));
    small.forEach(([name, value], i) => stat(name, value, PAD + i * 230, top + blockH * 0.97, 76));
    const rowsTop = top + blockH + 74;
    const room = bottom - rowsTop + 46;
    shown = Math.min(shown, Math.floor(room / minRow));
    rows(d.exercises.slice(0, shown), rowsTop, Math.min(112, room / shown));
  }

  // Footer
  ctx.font = `500 28px ${TEXT}`;
  ctx.fillStyle = C.faint;
  if (d.exercises.length > shown) {
    const n = d.exercises.length - shown;
    ctx.fillText(`+ ${n} more exercise${n > 1 ? "s" : ""}`, textX, H - 52);
  }
  const tag = "Train. Eat. Progress.";
  ctx.fillText(tag, W - PAD - ctx.measureText(tag).width, H - 52);
  ctx.fillStyle = accent;
  ctx.fillRect(0, H - 14, W, 14);

  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not render the card"))), "image/png"));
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
