import { formatDuration, formatWeight } from "@anvil/shared";
import type { SocialPost, Workout } from "./types";

export interface ShareCardData {
  title: string;
  subtitle: string;
  stats: Array<{ label: string; value: string }>;
  exercises: Array<{ name: string; detail: string }>;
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

export function cardFromWorkout(w: Workout, unit: "kg" | "lb"): ShareCardData {
  return {
    title: w.title,
    subtitle: new Date(w.end_time ?? w.start_time).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }),
    stats: [
      { label: "TIME", value: formatDuration(w.duration_seconds) },
      { label: "VOLUME", value: `${Math.round(formatWeight(w.total_volume_kg, unit)).toLocaleString()} ${unit}` },
      { label: "SETS", value: String(w.total_sets) },
    ],
    exercises: w.exercises.map((e) => ({ name: e.exercise_name, detail: setsSummary(e.sets, unit) })),
    prs: w.personal_records.length,
  };
}

export function cardFromPost(title: string, w: NonNullable<SocialPost["workout"]>, unit: "kg" | "lb", handle?: string): ShareCardData {
  return {
    title,
    subtitle: handle ? `by ${handle}` : "",
    stats: [
      { label: "TIME", value: formatDuration(w.duration_seconds) },
      { label: "VOLUME", value: `${Math.round(formatWeight(w.total_volume_kg, unit)).toLocaleString()} ${unit}` },
      { label: "SETS", value: String(w.total_sets) },
    ],
    exercises: w.exercises.map((e) => ({
      name: e.name,
      detail: setsSummary(e.sets, unit) || `${e.sets_count} sets`,
    })),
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

/** Renders a 1080x1350 (4:5) PNG of a workout in the app's black and accent style. */
export async function renderShareCard(d: ShareCardData): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const css = getComputedStyle(document.documentElement);
  const accent = css.getPropertyValue("--color-accent").trim() || "#8b5cf6";
  const onAccent = css.getPropertyValue("--color-on-accent").trim() || "#ffffff";
  const font = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const g = ctx.createRadialGradient(W * 0.85, -80, 40, W * 0.85, -80, 900);
  g.addColorStop(0, `${accent}55`);
  g.addColorStop(1, "transparent");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // brand row
  const tile = 96;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(72, 72, tile, tile, 24);
  ctx.fill();
  ctx.save();
  ctx.translate(72 + tile / 2, 72 + tile / 2);
  const k = (tile / 512) * 1.04;
  ctx.scale(k, k);
  ctx.translate(-260, -259);
  ctx.fillStyle = onAccent;
  ctx.fill(new Path2D(STRIKE));
  ctx.fill(new Path2D(BODY));
  ctx.restore();
  ctx.fillStyle = "#fff";
  ctx.font = `800 46px ${font}`;
  ctx.textBaseline = "middle";
  ctx.fillText("ANVIL", 190, 120);

  if (d.prs > 0) {
    const label = `${d.prs} PR${d.prs > 1 ? "s" : ""}`;
    ctx.font = `700 34px ${font}`;
    const tw = ctx.measureText(label).width + 56;
    ctx.fillStyle = "#F59E0B33";
    ctx.beginPath();
    ctx.roundRect(W - 72 - tw, 90, tw, 60, 30);
    ctx.fill();
    ctx.fillStyle = "#FBBF24";
    ctx.fillText(label, W - 72 - tw + 28, 121);
  }

  // title (wraps to two lines)
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#fff";
  ctx.font = `800 72px ${font}`;
  const titleLines = wrap(ctx, d.title, W - 144, 2);
  let y = 270;
  for (const line of titleLines) {
    ctx.fillText(line, 72, y);
    y += 84;
  }
  y -= 24;
  if (d.subtitle) {
    ctx.fillStyle = "#a39a91";
    ctx.font = `500 34px ${font}`;
    ctx.fillText(fit(ctx, d.subtitle, W - 144), 72, y + 20);
    y += 20;
  }

  // stats
  const sy = y + 80;
  const colW = (W - 144) / d.stats.length;
  d.stats.forEach((s, i) => {
    const x = 72 + i * colW;
    ctx.fillStyle = "#8a8178";
    ctx.font = `700 26px ${font}`;
    ctx.fillText(s.label, x, sy);
    ctx.fillStyle = "#fff";
    ctx.font = `800 54px ${font}`;
    ctx.fillText(fit(ctx, s.value, colW - 16), x, sy + 64);
  });

  const ruleY = sy + 110;
  ctx.strokeStyle = "#ffffff22";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(72, ruleY);
  ctx.lineTo(W - 72, ruleY);
  ctx.stroke();

  // exercises: name plus the actual sets
  const itemH = 96;
  const top = ruleY + 70;
  const room = H - 120 - top;
  const all = Math.floor(room / itemH);
  const max = d.exercises.length > all ? Math.floor((room - 50) / itemH) : all;
  const list = d.exercises.slice(0, Math.max(1, max));
  y = top;
  for (const e of list) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(84, y - 12, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = `700 38px ${font}`;
    ctx.fillText(fit(ctx, e.name, W - 144 - 40), 112, y);
    ctx.fillStyle = "#a39a91";
    ctx.font = `500 30px ${font}`;
    ctx.fillText(fit(ctx, e.detail, W - 144 - 40), 112, y + 42);
    y += itemH;
  }
  if (d.exercises.length > list.length) {
    ctx.fillStyle = "#8a8178";
    ctx.font = `600 30px ${font}`;
    ctx.fillText(`+ ${d.exercises.length - list.length} more exercises`, 112, y - 4);
  }

  ctx.fillStyle = "#6b635b";
  ctx.font = `600 30px ${font}`;
  ctx.fillText("Train. Eat. Progress.", 72, H - 72);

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
