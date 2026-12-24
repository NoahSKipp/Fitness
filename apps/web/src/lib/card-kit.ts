import { HEAVY_ART } from "./heavy-art";

/** Shared drawing pieces for the share cards and the year in review. */

const STRIKE = "M192 178 H382 C387 178 390 181 390 186 V202 H178 L187 183 C188 180 189.500 178 192 178 Z";
const BODY =
  "M178 212 H390 V236 C390 241 387 244 382 246 L346 254 C336 256 330 264 332 274 C335 292 346 310 368 320 C372 322 374 326 374 330 V342 C374 345 371 348 368 348 H306 C303 348 301 346 300 343 C296 330 284 321 269 321 C254 321 242 330 238 343 C237 346 235 348 232 348 H170 C167 348 164 345 164 342 V330 C164 326 166 322 170 320 C192 310 203 292 206 274 C208 262 201 255 189 253 C158 249 128 241 112 232 C108 229.500 109 223 114 221.500 L178 212 Z";

export function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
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

export function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t}…`;
}

export const DISPLAY = "'Barlow Condensed', 'Figtree Variable', system-ui, sans-serif";
export const TEXT = "'Figtree Variable', system-ui, -apple-system, Roboto, sans-serif";
export const C = {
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

export function trophy(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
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

const HEART =
  "M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5";

/** Filled heart (Lucide), 24x24 scaled to `size`. */
export function heartIcon(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.fillStyle = color;
  ctx.fill(new Path2D(HEART));
  ctx.restore();
}

export type LogoColors = { tile: string | null; strike: string; body: string };

/** The anvil with the word next to it. */
export function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, tile: number, colors: LogoColors) {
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
  ctx.font = `700 52px ${DISPLAY}`;
  ctx.textAlign = "left";
  ctx.fillStyle = colors.body;
  ctx.fillText("ANVIL", x + tile + 24, y + 60);
  ctx.letterSpacing = "0px";
}

/** Trained muscles in front of a weight plate. */
export function drawPlate(ctx: CanvasRenderingContext2D, figures: HTMLImageElement[], accent: string, cx: number, cy: number, radius: number) {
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
}

type Art = keyof typeof HEAVY_ART;

/** Typical or published weights in kg, light to heavy. Close enough together that three of one lead to the next. */
export const HEAVY_THINGS: Array<{ art: Art; kg: number; one: string; many: string }> = [
  { art: "gorilla", kg: 160, one: "a gorilla", many: "gorillas" },
  { art: "motorcycle", kg: 220, one: "a motorcycle", many: "motorcycles" },
  { art: "horse", kg: 500, one: "a horse", many: "horses" },
  { art: "car", kg: 1200, one: "a small car", many: "small cars" },
  { art: "hippo", kg: 1500, one: "a hippo", many: "hippos" },
  { art: "rhino", kg: 2300, one: "a rhino", many: "rhinos" },
  { art: "elephant", kg: 5500, one: "an elephant", many: "elephants" },
  { art: "trex", kg: 8000, one: "a T. rex", many: "T. rexes" },
  { art: "bus", kg: 12000, one: "a city bus", many: "city buses" },
  { art: "fireEngine", kg: 18000, one: "a fire engine", many: "fire engines" },
  { art: "whale", kg: 30000, one: "a humpback whale", many: "humpback whales" },
  { art: "locomotive", kg: 60000, one: "a steam locomotive", many: "steam locomotives" },
  { art: "blueWhale", kg: 140000, one: "a blue whale", many: "blue whales" },
  { art: "statueOfLiberty", kg: 254000, one: "the Statue of Liberty", many: "Statues of Liberty" },
  // At take-off with full tanks
  { art: "jumboJet", kg: 397000, one: "a full jumbo jet", many: "full jumbo jets" },
  { art: "rocket", kg: 550000, one: "a space rocket", many: "space rockets" },
  { art: "redeemer", kg: 635000, one: "Christ the Redeemer", many: "Christ the Redeemer statues" },
  { art: "saturnV", kg: 2_900_000, one: "a Saturn V moon rocket", many: "Saturn V moon rockets" },
  { art: "tokyoTower", kg: 4_000_000, one: "the Tokyo Tower", many: "Tokyo Towers" },
  // Nobody has published a weight: estimated from its size, sandstone and hollow top
  { art: "brandenburgGate", kg: 7_000_000, one: "the Brandenburg Gate", many: "Brandenburg Gates" },
  { art: "eiffel", kg: 10_100_000, one: "the Eiffel Tower", many: "Eiffel Towers" },
  { art: "pisa", kg: 14_500_000, one: "the Tower of Pisa", many: "Towers of Pisa" },
  { art: "titanic", kg: 52_310_000, one: "the Titanic", many: "Titanics" },
  { art: "empireState", kg: 331_000_000, one: "the Empire State Building", many: "Empire State Buildings" },
];

/** Four or five of the same is dull; there is always something bigger. */
const MOST = 3;

export interface HeavyThing {
  art: Art;
  count: number;
  /** "a city bus", "2 elephants" */
  name: string;
}

/** The closest match for a weight, at most three of a kind before something bigger takes over; null when it is too light. */
export function heavyThing(kg: number): HeavyThing | null {
  if (kg < 150) return null;
  const last = HEAVY_THINGS.length - 1;
  const best = HEAVY_THINGS.map((thing, i) => {
    const fits = Math.max(1, Math.round(kg / thing.kg));
    const count = i === last ? fits : Math.min(MOST, fits);
    // One big thing reads better than several small ones
    return { thing, count, off: Math.abs(count * thing.kg - kg) / kg + Math.min(count, MOST) * 0.02 };
  }).reduce((a, b) => (b.off < a.off ? b : a));
  return { art: best.thing.art, count: best.count, name: best.count === 1 ? best.thing.one : `${best.count} ${best.thing.many}` };
}

/** The illustration with a chalk outline (dark parts would vanish on slate), cut to its visible part so it can stand on a line. */
export async function loadArt(art: Art): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="640" height="640" viewBox="0 0 32 32">${HEAVY_ART[art]}</svg>`
  )}`;
  await img.decode();
  const full = document.createElement("canvas");
  full.width = full.height = 640;
  const ctx = full.getContext("2d")!;
  ctx.drawImage(img, 0, 0, 640, 640);
  const { data } = ctx.getImageData(0, 0, 640, 640);
  let [x0, y0, x1, y1] = [640, 640, 0, 0];
  for (let y = 0; y < 640; y++)
    for (let x = 0; x < 640; x++)
      if (data[(y * 640 + x) * 4 + 3] > 20) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x + 1);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y + 1);
      }
  const shape = document.createElement("canvas");
  shape.width = shape.height = 640;
  const sctx = shape.getContext("2d")!;
  sctx.drawImage(full, 0, 0);
  sctx.globalCompositeOperation = "source-in";
  sctx.fillStyle = C.ink;
  sctx.fillRect(0, 0, 640, 640);

  const edge = 12;
  const cut = document.createElement("canvas");
  cut.width = Math.max(1, x1 - x0) + edge * 2;
  cut.height = Math.max(1, y1 - y0) + edge * 2;
  const out = cut.getContext("2d")!;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    out.drawImage(shape, edge - x0 + Math.cos(a) * edge, edge - y0 + Math.sin(a) * edge);
  }
  out.drawImage(full, edge - x0, edge - y0);
  return cut;
}

/** `count` of them side by side in as many rows as look best, standing on `bottom`. `drop` 0..1 lets them fall into place. */
export function drawArt(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  count: number,
  box: { x: number; bottom: number; w: number; h: number },
  drop: (i: number) => number = () => 1
) {
  const shown = Math.min(9, count);
  const gap = 24;
  const sizeWith = (rows: number) => {
    const cols = Math.ceil(shown / rows);
    return Math.min((box.w - gap * (cols - 1)) / cols / img.width, (box.h - gap * (rows - 1)) / rows / img.height);
  };
  const rows = [1, 2, 3].reduce((a, b) => (sizeWith(b) > sizeWith(a) * 1.05 ? b : a));
  const cols = Math.ceil(shown / rows);
  const k = sizeWith(rows);
  const [w, h] = [img.width * k, img.height * k];
  for (let i = 0; i < shown; i++) {
    // The bottom row is filled first
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, shown - row * cols);
    const p = drop(i);
    if (p <= 0) continue;
    const x = box.x + box.w / 2 + ((i % cols) - (inRow - 1) / 2) * (w + gap) - w / 2;
    const y = box.bottom - h - row * (h + gap) - (1 - p) * 500;
    ctx.globalAlpha = Math.min(1, p * 2);
    ctx.drawImage(img, x, y, w, h);
    ctx.globalAlpha = 1;
  }
}
