import { MUSCLE_GROUP_LABELS, formatWeight, type MuscleGroup } from "@anvil/shared";
import { accentShades, getAppearance } from "./appearance";
import { bodyImages } from "./share-body";
import type { ShareCardData } from "./share-card";

const W = 1080;
const H = 1350;
const PAD = 72;

const STRIKE = "M192 178 H382 C387 178 390 181 390 186 V202 H178 L187 183 C188 180 189.500 178 192 178 Z";
const BODY =
  "M178 212 H390 V236 C390 241 387 244 382 246 L346 254 C336 256 330 264 332 274 C335 292 346 310 368 320 C372 322 374 326 374 330 V342 C374 345 371 348 368 348 H306 C303 348 301 346 300 343 C296 330 284 321 269 321 C254 321 242 330 238 343 C237 346 235 348 232 348 H170 C167 348 164 345 164 342 V330 C164 326 166 322 170 320 C192 310 203 292 206 274 C208 262 201 255 189 253 C158 249 128 241 112 232 C108 229.500 109 223 114 221.500 L178 212 Z";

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
  heart: "#f0929b",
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

type Assets = { accent: string; figures: HTMLImageElement[] };

/** A blank card plus the pieces the designs have in common. */
function makeKit(d: ShareCardData, { accent, figures }: Assets) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "alphabetic";

  const text = (s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "left") => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
    ctx.textAlign = "left";
    return ctx.measureText(s).width;
  };

  /** Biggest size up to `max` at which the text fits the room. */
  const sizeFor = (s: string, max: number, room: number) => {
    ctx.font = `700 100px ${DISPLAY}`;
    return Math.min(max, Math.floor((room / ctx.measureText(s).width) * 100));
  };

  const logo = (x: number, y: number, tile: number, colors: { tile: string | null; strike: string; body: string }) => {
    if (colors.tile) {
      ctx.fillStyle = colors.tile;
      ctx.beginPath();
      ctx.roundRect(x, y, tile, tile, 20);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(x + tile / 2, y + tile / 2);
    const k = (tile / 512) * 1.04;
    ctx.scale(k, k);
    ctx.translate(-260, -259);
    ctx.fillStyle = colors.strike;
    ctx.fill(new Path2D(STRIKE));
    ctx.fillStyle = colors.body;
    ctx.fill(new Path2D(BODY));
    ctx.restore();
    ctx.letterSpacing = "7px";
    text("ANVIL", x + tile + 24, y + 60, `700 52px ${DISPLAY}`, colors.body);
    ctx.letterSpacing = "0px";
  };

  /** Slate background with the brand row, the PR badge and the accent edge. */
  const frame = (badge = true) => {
    ctx.fillStyle = C.canvas;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = accent;
    ctx.fillRect(0, H - 14, W, 14);
    logo(PAD, 64, 84, { tile: C.raised, strike: accent, body: C.ink });
    if (badge && d.prs > 0) {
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
  };

  /** Title with the date below; returns the baseline of the last line. */
  const title = (size: number, maxLines: number) => {
    ctx.font = `700 ${size}px ${DISPLAY}`;
    const lines = wrap(ctx, d.title, W - PAD * 2, maxLines);
    let y = 164 + size;
    lines.forEach((line, i) => text(line, PAD, (y = 164 + size + i * (size - 2)), `700 ${size}px ${DISPLAY}`, C.ink));
    if (d.subtitle) {
      y += 52;
      ctx.font = `500 34px ${TEXT}`;
      text(fit(ctx, d.subtitle, W - PAD * 2), PAD, y, `500 34px ${TEXT}`, C.muted);
    }
    return y;
  };

  const footer = (left = "") => {
    text(left, PAD, H - 52, `500 28px ${TEXT}`, C.faint);
    text("Train. Eat. Progress.", W - PAD, H - 52, `500 28px ${TEXT}`, C.faint, "right");
  };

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

  return { canvas, ctx, accent, figures, text, sizeFor, logo, frame, title, footer, plate, stat, heroSize, hero };
}
type Kit = ReturnType<typeof makeKit>;

/** The whole workout at a glance. */
function drawSummary({ ctx, accent, frame, title, plate, stat, heroSize, hero, footer, text }: Kit, d: ShareCardData) {
  frame();
  const y = title(92, 2);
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

  const more = d.exercises.length - shown;
  footer();
  if (more > 0) text(`+ ${more} more exercise${more > 1 ? "s" : ""}`, textX, H - 52, `500 28px ${TEXT}`, C.faint);
}

/** Body map as the hero, with the hardest worked muscles named below. */
function drawMuscles({ accent, frame, title, plate, text, footer, ctx }: Kit, d: ShareCardData) {
  frame();
  const y = title(72, 1);
  const top = (Object.entries(d.muscles) as Array<[MuscleGroup, number]>)
    .filter(([, sets]) => sets > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  const radius = Math.min(372, (H - 330 - y) / 2);
  plate(W / 2, y + 46 + radius, radius);
  const col = (W - PAD * 2) / Math.max(1, top.length);
  top.forEach(([muscle, sets], i) => {
    const x = PAD + col * (i + 0.5);
    ctx.font = `600 34px ${TEXT}`;
    text(fit(ctx, MUSCLE_GROUP_LABELS[muscle] ?? muscle, col - 20), x, H - 190, `600 34px ${TEXT}`, C.ink, "center");
    text(`${sets} set${sets === 1 ? "" : "s"}`, x, H - 138, `700 44px ${DISPLAY}`, accent, "center");
  });
  footer();
}

/** Scoreboard: nothing but big numbers. */
function drawNumbers({ ctx, accent, frame, title, text, sizeFor, footer }: Kit, d: ShareCardData) {
  frame(false);
  const y = title(92, 2);
  const lines: Array<[string, string, string]> = [["Time", d.time, C.ink]];
  if (d.volume) lines.push(["Volume", `${d.volume.value} ${d.volume.unit}`, accent]);
  lines.push(["Exercises", String(d.exercises.length), C.ink], ["Sets", String(d.sets), C.ink]);
  if (d.prs > 0) lines.push(["Records", String(d.prs), C.gold]);
  const top = y + 40;
  const rowH = Math.min(210, (H - 110 - top) / lines.length);
  lines.forEach(([name, value, color], i) => {
    const line = top + rowH * i;
    ctx.fillStyle = C.raised;
    ctx.fillRect(PAD, line, W - PAD * 2, 3);
    const size = sizeFor(value, rowH * 0.86, 640);
    const base = line + rowH / 2 + size * 0.36;
    text(name, PAD, line + rowH / 2 + 14, `600 40px ${TEXT}`, C.muted);
    const w = text(value, W - PAD, base, `700 ${size}px ${DISPLAY}`, color, "right");
    if (color === C.gold) trophy(ctx, W - PAD - w - size * 0.72 - 24, line + rowH / 2 - size * 0.36, size * 0.72, C.gold);
  });
  footer();
}

/** The full exercise list, each with its best set. */
function drawExercises({ ctx, accent, frame, title, text, footer }: Kit, d: ShareCardData) {
  frame();
  const y = title(72, 2);
  const top = y + 44;
  const max = Math.min(10, Math.floor((H - 110 - top) / 84));
  const list = d.exercises.slice(0, max);
  const rowH = Math.min(128, (H - 110 - top) / list.length);
  list.forEach((e, i) => {
    const mid = top + rowH * (i + 0.5);
    if (i % 2 === 0) {
      ctx.fillStyle = C.surface;
      ctx.beginPath();
      ctx.roundRect(PAD - 28, mid - rowH / 2, W - PAD * 2 + 56, rowH, 20);
      ctx.fill();
    }
    text(`${e.sets}×`, PAD, mid + 19, `700 54px ${DISPLAY}`, accent);
    let right = W - PAD;
    if (e.best) right -= text(e.best, right, mid + 17, `700 48px ${DISPLAY}`, e.record ? C.gold : C.ink, "right") + 24;
    if (e.record) {
      trophy(ctx, right - 20, mid - 19, 36, C.gold);
      right -= 44;
    }
    ctx.font = `600 38px ${TEXT}`;
    text(fit(ctx, e.name, right - PAD - 100), PAD + 96, mid + 13, `600 38px ${TEXT}`, C.ink);
  });
  const more = d.exercises.length - list.length;
  footer(more > 0 ? `+ ${more} more exercise${more > 1 ? "s" : ""}` : "");
}

const SPLIT: Array<[string, MuscleGroup[]]> = [
  ["Chest", ["chest"]],
  ["Back", ["upper_back", "lats", "lower_back", "traps"]],
  ["Shoulders", ["shoulders"]],
  ["Arms", ["biceps", "triceps", "forearms"]],
  ["Legs", ["quads", "hamstrings", "glutes", "calves", "adductors", "abductors"]],
  ["Core", ["abs", "obliques"]],
  ["Cardio", ["cardio"]],
  ["Full body", ["full_body"]],
];

/** Sets per body part, longest bar first. */
export function muscleSplit(muscles: ShareCardData["muscles"]): Array<{ name: string; sets: number }> {
  return SPLIT.map(([name, parts]) => ({ name, sets: parts.reduce((n, m) => n + (muscles[m] ?? 0), 0) }))
    .filter((g) => g.sets > 0)
    .sort((a, b) => b.sets - a.sets);
}

function drawSplit({ ctx, accent, frame, title, text, footer }: Kit, d: ShareCardData) {
  frame();
  const y = title(92, 2);
  const groups = muscleSplit(d.muscles);
  const total = groups.reduce((n, g) => n + g.sets, 0);
  const top = y + 60;
  const rowH = Math.min(170, (H - 120 - top) / groups.length);
  const barH = rowH * 0.36;
  groups.forEach((g, i) => {
    const at = top + rowH * i;
    text(g.name, PAD, at + rowH * 0.32, `700 ${Math.min(56, rowH * 0.4)}px ${DISPLAY}`, C.ink);
    text(`${g.sets} sets · ${Math.round((g.sets / total) * 100)}%`, W - PAD, at + rowH * 0.32, `600 34px ${TEXT}`, C.muted, "right");
    ctx.fillStyle = C.well;
    ctx.beginPath();
    ctx.roundRect(PAD, at + rowH * 0.44, W - PAD * 2, barH, 12);
    ctx.fill();
    ctx.fillStyle = i === 0 ? accent : C.ink;
    ctx.beginPath();
    ctx.roundRect(PAD, at + rowH * 0.44, (W - PAD * 2) * (g.sets / groups[0].sets), barH, 12);
    ctx.fill();
  });
  footer();
}

/** Gold card for the records of the day. */
function drawRecords({ ctx, text, logo }: Kit, d: ShareCardData) {
  ctx.fillStyle = C.gold;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.globalAlpha = 0.14;
  trophy(ctx, W - 610, 120, 640, C.canvas);
  ctx.restore();
  logo(PAD, 64, 84, { tile: null, strike: C.canvas, body: C.canvas });
  const numW = text(String(d.prs), PAD - 8, 500, `700 380px ${DISPLAY}`, C.canvas);
  text("new", PAD + numW + 16, 392, `700 96px ${DISPLAY}`, C.canvas);
  text(d.prs === 1 ? "record" : "records", PAD + numW + 16, 488, `700 96px ${DISPLAY}`, C.canvas);
  ctx.font = `600 38px ${TEXT}`;
  text(fit(ctx, d.title, W - PAD * 2), PAD, 590, `600 38px ${TEXT}`, C.canvas);
  const list = d.records.slice(0, d.records.length > 6 ? 5 : 6);
  list.forEach((r, i) => {
    const at = 700 + i * 100;
    ctx.fillStyle = C.canvas;
    ctx.fillRect(PAD, at - 62, W - PAD * 2, 3);
    const w = text(r.label, W - PAD, at + 6, `700 52px ${DISPLAY}`, C.canvas, "right");
    ctx.font = `600 36px ${TEXT}`;
    text(fit(ctx, r.exercise, W - PAD * 2 - w - 30), PAD, at + 3, `600 36px ${TEXT}`, C.canvas);
  });
  const more = d.prs - list.length;
  if (list.length > 0 && more > 0) text(`+ ${more} more`, PAD, H - 52, `600 32px ${TEXT}`, C.canvas);
  if (d.subtitle) text(d.subtitle, W - PAD, H - 52, `600 32px ${TEXT}`, C.canvas, "right");
}

/** Typical weights in kg, light to heavy. */
const HEAVY_THINGS: Array<[number, string, string]> = [
  [270, "a grizzly bear", "grizzly bears"],
  [480, "a grand piano", "grand pianos"],
  [1200, "a small car", "small cars"],
  [5500, "an elephant", "elephants"],
  [12000, "a city bus", "city buses"],
  [30000, "a humpback whale", "humpback whales"],
  [140000, "a blue whale", "blue whales"],
];

/** "about as heavy as 2 elephants", or null for a light workout. */
export function heavyAs(kg: number): string | null {
  const thing = [...HEAVY_THINGS].reverse().find(([weight]) => kg >= weight * 0.95);
  if (!thing) return null;
  const n = Math.round(kg / thing[0]);
  return `About as heavy as ${n <= 1 ? thing[1] : `${n} ${thing[2]}`}`;
}

/** The volume, stacked up as weight plates. */
function drawPlates({ ctx, accent, frame, text, sizeFor, footer }: Kit, d: ShareCardData) {
  frame();
  const total = formatWeight(d.volumeKg, d.unit);
  const per = [5, 10, 20, 50, 100, 200, 500, 1000].find((p) => total / p <= 130) ?? 1000;
  const count = Math.max(1, Math.round(total / per));
  const value = `${d.volume!.value} ${d.volume!.unit}`;
  const size = sizeFor(value, 250, W - PAD * 2);
  const base = 200 + size * 0.86;
  text(value, PAD - 4, base, `700 ${size}px ${DISPLAY}`, C.ink);
  const line = heavyAs(d.volumeKg);
  text(line ?? "lifted in one workout", PAD, base + 66, `600 40px ${TEXT}`, accent);

  const top = base + 118;
  const boxW = W - PAD * 2;
  const boxH = H - 170 - top;
  // Largest plates that still fit the box
  let cols = 1;
  while (Math.ceil(count / cols) * (boxW / cols) > boxH) cols++;
  const cell = Math.min(boxW / cols, 210);
  for (let i = 0; i < count; i++) {
    const cx = PAD + cell * ((i % cols) + 0.5);
    const cy = top + cell * (Math.floor(i / cols) + 0.5);
    const ring = (r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, cell * r, 0, Math.PI * 2);
      ctx.fill();
    };
    ring(0.45, accent);
    ring(0.36, C.well);
    ring(0.3, accent);
    ring(0.09, C.canvas);
  }
  footer(`Each plate is ${per.toLocaleString()} ${d.unit}`);
}

/** Heart rate over the workout. */
function drawHeart({ ctx, frame, title, text, footer }: Kit, d: ShareCardData) {
  frame();
  const y = title(72, 2);
  const h = d.heart!;
  const stats: Array<[string, string]> = [["Average", String(h.avg ?? "–")], ["Highest", String(h.max ?? "–")]];
  if (h.kcal) stats.push(["Active kcal", h.kcal.toLocaleString()]);
  stats.push(["Time", d.time]);
  const colW = (W - PAD * 2) / stats.length;
  stats.forEach(([name, value], i) => {
    text(name, PAD + colW * i, y + 96, `600 30px ${TEXT}`, C.muted);
    text(value, PAD + colW * i, y + 190, `700 100px ${DISPLAY}`, i < 2 ? C.heart : C.ink);
  });
  const top = y + 270;
  const bottom = H - 150;
  // At most 90 points, each the average of its stretch: a calm line instead of jitter
  const n = Math.min(90, h.bpm.length);
  const pts = Array.from({ length: n }, (_, i) => {
    const part = h.bpm.slice(Math.floor((i * h.bpm.length) / n), Math.floor(((i + 1) * h.bpm.length) / n));
    return part.reduce((a, b) => a + b, 0) / part.length;
  });
  const lo = Math.min(...pts) - 6;
  const hi = Math.max(...pts) + 6;
  const px = (i: number) => (W * i) / (n - 1);
  const py = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const path = new Path2D();
  path.moveTo(0, py(pts[0]));
  for (let i = 1; i < n; i++) path.quadraticCurveTo(px(i - 1), py(pts[i - 1]), (px(i - 1) + px(i)) / 2, (py(pts[i - 1]) + py(pts[i])) / 2);
  path.lineTo(W, py(pts[n - 1]));
  const area = new Path2D(path);
  area.lineTo(W, H - 14);
  area.lineTo(0, H - 14);
  area.closePath();
  const fade = ctx.createLinearGradient(0, top, 0, H);
  fade.addColorStop(0, "rgba(240,146,155,0.42)");
  fade.addColorStop(1, "rgba(240,146,155,0)");
  ctx.fillStyle = fade;
  ctx.fill(area);
  ctx.strokeStyle = C.heart;
  ctx.lineWidth = 9;
  ctx.lineJoin = "round";
  ctx.stroke(path);
  footer();
}

/** No background: made for placing on top of a photo or story. */
function drawSticker({ ctx, accent, figures, text, sizeFor, logo }: Kit, d: ShareCardData) {
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 4;
  const figH = 520;
  figures.forEach((img, i) => {
    const w = figH * (img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0.5);
    ctx.drawImage(img, W / 2 + (i === 0 ? -150 : 150) - w / 2, 40, w, figH);
  });
  ctx.font = `700 84px ${DISPLAY}`;
  const lines = wrap(ctx, d.title, W - PAD * 2, 2);
  lines.forEach((line, i) => text(line, W / 2, 670 + i * 84, `700 84px ${DISPLAY}`, C.ink, "center"));
  let y = 670 + (lines.length - 1) * 84;
  const hero = d.volume ? `${d.volume.value} ${d.volume.unit}` : d.time;
  const size = sizeFor(hero, 240, W - PAD * 2);
  y += 60 + size * 0.76;
  text(hero, W / 2, y, `700 ${size}px ${DISPLAY}`, accent, "center");
  const stats: Array<[string, string, string]> = [["Sets", String(d.sets), C.ink]];
  if (d.volume) stats.unshift(["Time", d.time, C.ink]);
  if (d.prs > 0) stats.push([d.prs === 1 ? "Record" : "Records", String(d.prs), C.gold]);
  const col = 270;
  stats.forEach(([name, value, color], i) => {
    const x = W / 2 + (i - (stats.length - 1) / 2) * col;
    text(value, x, y + 124, `700 88px ${DISPLAY}`, color, "center");
    text(name, x, y + 172, `600 34px ${TEXT}`, C.ink, "center");
  });
  logo(W / 2 - 132, H - 124, 84, { tile: null, strike: accent, body: C.ink });
}

export interface ShareVariant {
  id: string;
  label: string;
  /** Has no background of its own. */
  transparent?: boolean;
  render: () => Promise<Blob>;
}

/** The designs that make sense for this workout, in the order they are offered. Each one is a 1080x1350 PNG. */
export function shareVariants(d: ShareCardData): ShareVariant[] {
  let assets: Promise<Assets> | null = null;
  const load = () =>
    (assets ??= (async () => {
      // Always the dark look, also when the app itself is set to light
      const shades = accentShades({ ...getAppearance(), mode: "dark" });
      const [figures] = await Promise.all([
        bodyImages(d.muscles, { strong: shades.accent, weak: shades.dark, neutral: C.body, line: C.well }).catch(() => []),
        // A canvas does not wait for web fonts by itself
        document.fonts.load(`700 80px 'Barlow Condensed'`, d.title).catch(() => []),
        document.fonts.load(`600 34px 'Figtree Variable'`, d.title).catch(() => []),
      ]);
      return { accent: shades.accent, figures };
    })());
  const has = d.exercises.length > 0;
  const trained = muscleSplit(d.muscles).length;
  const all: Array<[string, string, (k: Kit, d: ShareCardData) => void, boolean]> = [
    ["summary", "Summary", drawSummary, true],
    ["muscles", "Muscles", drawMuscles, trained > 0],
    ["numbers", "Numbers", drawNumbers, true],
    ["exercises", "Exercises", drawExercises, has],
    ["records", "Records", drawRecords, d.prs > 0],
    ["split", "Muscle split", drawSplit, trained > 0],
    ["plates", "Plates", drawPlates, d.volume !== null],
    ["heart", "Heart rate", drawHeart, d.heart !== null],
    ["sticker", "Sticker", drawSticker, true],
  ];
  return all
    .filter(([, , , fits]) => fits)
    .map(([id, label, draw]) => ({
      id,
      label,
      transparent: id === "sticker",
      render: async () => {
        const kit = makeKit(d, await load());
        draw(kit, d);
        return new Promise<Blob>((resolve, reject) =>
          kit.canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not render the card"))), "image/png")
        );
      },
    }));
}
