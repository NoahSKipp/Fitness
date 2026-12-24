import { formatWeight, type MuscleGroup, type WeightUnit } from "@anvil/shared";
import { accentShades, getAppearance } from "./appearance";
import { C, DISPLAY, TEXT, drawArt, drawLogo, drawPlate, fit, heavyThing, loadArt, trophy, wrap, type HeavyThing } from "./card-kit";
import { bodyImages } from "./share-body";
import { muscleSplit } from "./share-designs";

/** Answer of GET /analytics/years/:year */
export interface YearReview {
  year: number;
  years: Array<{ year: number; workouts: number }>;
  first_workout_date: string;
  total_workouts: number;
  workouts: number;
  seconds: number;
  volume_kg: number;
  sets: number;
  reps: number;
  distance_km: number;
  active_kcal: number;
  previous: { workouts: number; volume_kg: number } | null;
  active_days: string[];
  longest_week_streak: number;
  /** Monday first */
  weekdays: number[];
  hours: number[];
  exercise_count: number;
  exercises: Array<{ name: string; sets: number; workouts: number; best_kg: number }>;
  muscles: Partial<Record<MuscleGroup, number>>;
  records: number;
  best_gain: { name: string; from_kg: number; to_kg: number } | null;
  biggest: { title: string; date: string; volume_kg: number };
  longest: { title: string; date: string; seconds: number };
  nutrition: {
    days: number;
    avg_kcal: number;
    avg_protein_g: number;
    water_l: number;
    foods: Array<{ name: string; times: number }>;
  } | null;
}

export const PAGE_W = 1080;
export const PAGE_H = 1920;
const W = PAGE_W;
const H = PAGE_H;
const PAD = 84;
const ROOM = W - PAD * 2;
/** Long past the last animation: the finished page. */
const DONE = 99;

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface Look {
  bg: string;
  fg: string;
  muted: string;
  /** The one colour that stands out */
  hot: string;
  /** Empty bars and tracks */
  track: string;
}

interface Assets {
  accent: string;
  onAccent: string;
  figures: HTMLImageElement[];
  thing: HeavyThing | null;
  art: HTMLCanvasElement | null;
}

const num = (n: number) => Math.round(n).toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" });

/** What part of the day most workouts started in. */
export function dayPart(hours: number[]): { name: string; share: number } {
  const total = hours.reduce((a, b) => a + b, 0) || 1;
  const parts: Array<[string, (h: number) => boolean]> = [
    ["Early bird", (h) => h >= 4 && h < 10],
    ["Midday lifter", (h) => h >= 10 && h < 15],
    ["After-work lifter", (h) => h >= 15 && h < 20],
    ["Night owl", (h) => h >= 20 || h < 4],
  ];
  return parts
    .map(([name, has]) => ({ name, share: hours.reduce((n, count, h) => n + (has(h) ? count : 0), 0) / total }))
    .reduce((a, b) => (b.share > a.share ? b : a));
}

/** "12% more than in 2025", or null when there is nothing fair to compare with. */
export function versus(now: number, before: number | undefined, year: number): string | null {
  if (!before) return null;
  const pct = Math.round((now / before - 1) * 100);
  if (pct === 0) return `The same as in ${year - 1}`;
  if (pct > 300) return `${(now / before).toFixed(1)} times as much as in ${year - 1}`;
  return `${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} than in ${year - 1}`;
}

function makePen(ctx: CanvasRenderingContext2D, look: Look, t: number) {
  /** 0 to 1, slowing down at the end. */
  const at = (start: number, seconds = 0.6) => 1 - (1 - Math.min(1, Math.max(0, (t - start) / seconds))) ** 3;
  const text = (s: string, x: number, y: number, font: string, color = look.fg, align: CanvasTextAlign = "left") => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(s, x, y);
    ctx.textAlign = "left";
    return ctx.measureText(s).width;
  };
  /** Runs `draw` so that it fades in and rises into place. */
  const rise = (start: number, draw: () => void, by = 70) => {
    const p = at(start);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha *= p;
    ctx.translate(0, (1 - p) * by);
    draw();
    ctx.restore();
  };
  const sizeFor = (s: string, max: number, room = ROOM) => {
    ctx.font = `700 100px ${DISPLAY}`;
    return Math.min(max, Math.floor((room / ctx.measureText(s).width) * 100));
  };
  const headline = (s: string, y: number, start: number, size = 100, color = look.fg) =>
    rise(start, () => text(s, PAD, y, `700 ${sizeFor(s, size)}px ${DISPLAY}`, color));
  const note = (s: string, y: number, start: number, color = look.muted) =>
    rise(start, () => {
      ctx.font = `600 44px ${TEXT}`;
      text(fit(ctx, s, ROOM), PAD, y, `600 44px ${TEXT}`, color);
    });
  /** Counts up to `value` in the biggest type that fits; returns the size. */
  const count = (value: number, unit: string, y: number, start: number, max = 420, color = look.hot, seconds = 1.4) => {
    const full = `${num(value)}${unit}`;
    const size = sizeFor(full, max);
    rise(start, () => text(`${num(value * at(start, seconds))}${unit}`, PAD - size * 0.02, y, `700 ${size}px ${DISPLAY}`, color));
    return size;
  };
  const bar = (x: number, y: number, w: number, h: number, color: string, r = 12) => {
    if (w <= 0 || h <= 0) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
    ctx.fill();
  };
  return { ctx, look, t, at, text, rise, sizeFor, headline, note, count, bar };
}
type Pen = ReturnType<typeof makePen>;

function weightPlate({ ctx }: Pen, cx: number, cy: number, r: number, color: string, hole: string) {
  const ring = (size: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(cx, cy, r * size, 0, Math.PI * 2);
    ctx.fill();
  };
  ring(1, color);
  ring(0.86, hole);
  ring(0.8, color);
  ring(0.3, hole);
  ring(0.24, color);
  ring(0.1, hole);
}

export interface YearPage {
  id: string;
  /** Reads the page out loud, also the picture's description. */
  alt: string;
  bg: string;
  fg: string;
  draw: (ctx: CanvasRenderingContext2D, t: number) => void;
}

export async function yearPages(r: YearReview, person: string, unit: WeightUnit): Promise<YearPage[]> {
  const shades = accentShades({ ...getAppearance(), mode: "dark" });
  const thing = heavyThing(r.volume_kg);
  const [figures, art] = await Promise.all([
    bodyImages(r.muscles, { strong: shades.accent, weak: shades.dark, neutral: C.body, line: C.well }).catch(() => []),
    thing ? loadArt(thing.art).catch(() => null) : null,
    document.fonts.load(`700 80px 'Barlow Condensed'`, "Year 2026").catch(() => []),
    document.fonts.load(`600 44px 'Figtree Variable'`, "Year 2026").catch(() => []),
  ]);
  const assets: Assets = { accent: shades.accent, onAccent: shades.onAccent, figures, thing, art };

  const slate: Look = { bg: C.canvas, fg: C.ink, muted: C.muted, hot: assets.accent, track: C.raised };
  const chalk: Look = { bg: C.ink, fg: C.canvas, muted: "#566066", hot: C.canvas, track: "#cfd4d0" };
  const hot: Look = { bg: assets.accent, fg: assets.onAccent, muted: assets.onAccent, hot: assets.onAccent, track: "rgba(0,0,0,0.16)" };
  const gold: Look = { bg: C.gold, fg: C.canvas, muted: "#4a4128", hot: C.canvas, track: "#d3ae4f" };

  const weight = (kg: number) => formatWeight(kg, unit);
  const hours = Math.round(r.seconds / 3600);
  const streak = r.longest_week_streak > 1;
  const split = muscleSplit(r.muscles);
  const splitTotal = split.reduce((n, g) => n + g.sets, 0) || 1;
  const pages: YearPage[] = [];
  const add = (id: string, alt: string, look: Look, draw: (p: Pen) => void) =>
    pages.push({
      id,
      alt,
      bg: look.bg,
      fg: look.fg,
      draw: (ctx, t) => {
        ctx.fillStyle = look.bg;
        ctx.fillRect(0, 0, W, H);
        ctx.textBaseline = "alphabetic";
        draw(makePen(ctx, look, t));
        // Signature, so every shared page says where it is from
        const strike = look === slate ? assets.accent : look.fg;
        drawLogo(ctx, PAD - 14, H - 150, 84, { tile: null, strike, body: look.fg });
        const tag = `${r.year} in Iron`;
        ctx.font = `700 52px ${DISPLAY}`;
        ctx.fillStyle = look.fg;
        ctx.textAlign = "right";
        ctx.fillText(tag, W - PAD, H - 90);
        ctx.textAlign = "left";
      },
    });

  add("intro", `${person}, your ${r.year} in Iron`, hot, (p) => {
    const roll = p.at(0, 1.4);
    weightPlate(p, W - 170 + (1 - roll) * 900, 1290, 560, "rgba(0,0,0,0.12)", assets.accent);
    p.ctx.font = `700 110px ${DISPLAY}`;
    const name = fit(p.ctx, person, ROOM);
    p.rise(0.3, () => p.text(name, PAD, 330, `700 110px ${DISPLAY}`));
    p.rise(0.55, () => p.text(String(r.year), PAD - 14, 820, `700 ${p.sizeFor(String(r.year), 620, ROOM + 20)}px ${DISPLAY}`), 160);
    p.headline("in Iron", 1050, 0.85, 240);
    p.note("Everything you lifted, in a few pages.", 1160, 1.3);
  });

  const firstYear = Number(r.first_workout_date.slice(0, 4));
  if (r.years.length > 1) {
    const start = new Date(`${r.first_workout_date}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    add("since", `Training since ${start}, ${plural(r.total_workouts, "workout")} in total`, slate, (p) => {
      p.headline("Training since", 300, 0.1);
      p.headline(start, 480, 0.3, 190, assets.accent);
      const list = r.years.filter((y) => y.year <= r.year).slice(-7);
      const max = Math.max(...list.map((y) => y.workouts));
      const gap = 28;
      const w = Math.min(220, (ROOM - gap * (list.length - 1)) / list.length);
      list.forEach((y, i) => {
        const x = PAD + i * (w + gap);
        const grow = p.at(0.7 + i * 0.12, 0.8);
        const h = Math.max(10, (y.workouts / max) * 700) * grow;
        p.bar(x, 1420 - h, w, h, y.year === r.year ? assets.accent : C.body, 18);
        p.rise(1 + i * 0.12, () => {
          p.text(String(y.year), x + w / 2, 1484, `700 52px ${DISPLAY}`, y.year === r.year ? C.ink : C.muted, "center");
          p.text(num(y.workouts), x + w / 2, 1420 - h - 24, `700 60px ${DISPLAY}`, C.ink, "center");
        });
      });
      p.note(`${plural(r.total_workouts, "workout")} so far.`, 1620, 1.6, C.ink);
      if (r.year > firstYear) p.note(`Year ${r.year - firstYear + 1}, and still going.`, 1684, 1.8);
    });
  }

  const more = versus(r.workouts, r.previous?.workouts, r.year);
  add("workouts", `You trained ${plural(r.workouts, "time")}, ${plural(hours, "hour")} in total. ${more ?? ""}`, chalk, (p) => {
    p.headline("You showed up", 270, 0.1);
    p.count(r.workouts, "", 640, 0.3, 440);
    p.headline(r.workouts === 1 ? "time" : "times", 770, 0.6, 120);
    // One chalk mark per day, a row per month
    const trained = new Set(r.active_days);
    const top = 860;
    const rowH = 54;
    const step = (ROOM - 100) / 31;
    MONTHS.forEach((m, month) => {
      const y = top + month * rowH;
      const show = p.at(0.8 + month * 0.09, 0.4);
      if (show <= 0) return;
      p.ctx.globalAlpha = show;
      p.text(m, PAD, y + 36, `600 34px ${TEXT}`, chalk.muted);
      const days = new Date(r.year, month + 1, 0).getDate();
      for (let d = 1; d <= days; d++) {
        const on = trained.has(`${r.year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
        p.bar(PAD + 100 + (d - 1) * step, y, on ? 17 : 8, 40, on ? assets.accent : chalk.track, 6);
      }
      p.ctx.globalAlpha = 1;
    });
    p.note(`${plural(hours, "hour")} of training`, 1610, 2, C.canvas);
    if (more) p.note(more, 1674, 2.2);
  });

  if (r.volume_kg > 0) {
    const total = weight(r.volume_kg);
    const change = versus(r.volume_kg, r.previous?.volume_kg, r.year);
    add("volume", `You moved ${num(total)} ${unit}${thing ? `, about as heavy as ${thing.name}` : ""}`, slate, (p) => {
      p.headline("You moved", 270, 0.1);
      const size = p.count(total, ` ${unit}`, 540, 0.3, 300, assets.accent, 1.8);
      p.note(`${plural(r.sets, "set")} and ${plural(r.reps, "rep")}`, 540 + size * 0.1 + 80, 1);
      if (thing) {
        p.headline("About as heavy as", 830, 1.7, 84);
        p.headline(thing.name, 970, 1.9, 150, C.ink);
        if (art) {
          p.bar(PAD, 1560, ROOM * p.at(1.9, 0.7), 12, assets.accent, 6);
          drawArt(p.ctx, art, thing.count, { x: PAD, bottom: 1562, w: ROOM, h: 520 }, (i) => p.at(2.1 + i * 0.15, 0.5));
        }
      }
      if (change) p.note(change, 1676, 2.8);
    });
  }

  if (r.exercises.length > 0) {
    const [first, ...rest] = r.exercises;
    add("exercises", `Your favourite exercise: ${first.name}. Then ${rest.map((e) => e.name).join(", ")}`, hot, (p) => {
      if (rest.length < 3) weightPlate(p, W - 170, 1290, 560 * p.at(0, 1), "rgba(0,0,0,0.12)", assets.accent);
      p.headline("Your favourite", 270, 0.1);
      p.ctx.font = `700 190px ${DISPLAY}`;
      const lines = wrap(p.ctx, first.name, ROOM, 3);
      const size = Math.min(190, ...lines.map((l) => p.sizeFor(l, 190)));
      lines.forEach((l, i) => p.rise(0.4 + i * 0.15, () => p.text(l, PAD, 300 + size * (i + 0.9), `700 ${size}px ${DISPLAY}`)));
      const y = 300 + size * (lines.length - 0.1) + 90;
      const best = first.best_kg > 0 ? `, up to ${weight(first.best_kg).toLocaleString("en-US")} ${unit}` : "";
      p.note(`${plural(first.sets, "set")} in ${plural(first.workouts, "workout")}${best}`, y, 1);
      const top = Math.max(1000, y + 110);
      const rowH = Math.min(150, (1690 - top) / Math.max(1, rest.length));
      rest.forEach((e, i) =>
        p.rise(1.4 + i * 0.18, () => {
          const mid = top + rowH * i;
          p.bar(PAD, mid, ROOM, 4, assets.onAccent, 0);
          p.text(String(i + 2), PAD, mid + rowH * 0.66, `700 88px ${DISPLAY}`);
          const w = p.text(plural(e.sets, "set"), W - PAD, mid + rowH * 0.62, `700 60px ${DISPLAY}`, assets.onAccent, "right");
          p.ctx.font = `600 46px ${TEXT}`;
          p.text(fit(p.ctx, e.name, ROOM - 90 - w - 30), PAD + 90, mid + rowH * 0.6, `600 46px ${TEXT}`);
        })
      );
      if (rest.length > 0) p.note(`Out of ${plural(r.exercise_count, "different exercise")}`, 1716, 2.2);
    });
  }

  if (split.length > 0) {
    add("muscles", `Most trained: ${split.slice(0, 5).map((g) => `${g.name} ${Math.round((g.sets / splitTotal) * 100)}%`).join(", ")}`, slate, (p) => {
      p.headline("Most trained", 270, 0.1);
      p.headline(split[0].name, 440, 0.3, 200, assets.accent);
      const grow = p.at(0.4, 0.8);
      p.ctx.save();
      p.ctx.globalAlpha = grow;
      drawPlate(p.ctx, figures, assets.accent, W / 2, 840, 340 * (0.7 + 0.3 * grow));
      p.ctx.restore();
      const list = split.slice(0, 5);
      const rowH = 96;
      list.forEach((g, i) => {
        const y = 1260 + i * rowH;
        const show = p.at(1 + i * 0.13, 0.7);
        if (show <= 0) return;
        p.text(g.name, PAD, y + 40, `700 56px ${DISPLAY}`, C.ink);
        p.bar(PAD + 250, y, ROOM - 390, 46, C.raised);
        p.bar(PAD + 250, y, (ROOM - 390) * (g.sets / list[0].sets) * show, 46, i === 0 ? assets.accent : C.ink);
        p.text(`${Math.round((g.sets / splitTotal) * 100)}%`, W - PAD, y + 40, `700 56px ${DISPLAY}`, C.ink, "right");
      });
    });
  }

  const topDay = r.weekdays.indexOf(Math.max(...r.weekdays));
  const part = dayPart(r.hours);
  add("rhythm", `${WEEKDAYS[topDay]} was your day. ${part.name}.${streak ? ` ${num(r.longest_week_streak)} weeks in a row` : ""}`, chalk, (p) => {
    p.headline(`${WEEKDAYS[topDay]} was your day`, 280, 0.1, 150);
    const max = Math.max(...r.weekdays);
    const w = (ROOM - 6 * 24) / 7;
    r.weekdays.forEach((n, i) => {
      const h = Math.max(8, (n / max) * 380) * p.at(0.4 + i * 0.08, 0.7);
      const x = PAD + i * (w + 24);
      p.bar(x, 760 - h, w, h, i === topDay ? assets.accent : C.canvas, 14);
      p.text(WEEKDAYS[i].slice(0, 2), x + w / 2, 822, `600 40px ${TEXT}`, i === topDay ? C.canvas : chalk.muted, "center");
    });
    p.headline(part.name, 1020, 1.1, 130);
    const maxHour = Math.max(...r.hours);
    const step = ROOM / 24;
    r.hours.forEach((n, h) => {
      const size = Math.max(8, (n / maxHour) * 170) * p.at(1.3 + h * 0.02, 0.5);
      p.bar(PAD + h * step + 5, 1250 - size, step - 10, size, n === maxHour ? assets.accent : n > 0 ? C.canvas : chalk.track, 8);
    });
    p.rise(1.5, () =>
      ["00:00", "06:00", "12:00", "18:00", "24:00"].forEach((s, i) =>
        p.text(s, PAD + (ROOM * i) / 4, 1304, `600 34px ${TEXT}`, chalk.muted, i === 0 ? "left" : i === 4 ? "right" : "center")
      )
    );
    if (!streak) return;
    const size = p.count(r.longest_week_streak, "", 1620, 1.9, 280, C.canvas, 1);
    p.ctx.font = `700 ${size}px ${DISPLAY}`;
    const numW = p.ctx.measureText(num(r.longest_week_streak)).width;
    p.rise(2, () => {
      p.text("weeks in a row", PAD + numW + 30, 1540, `700 84px ${DISPLAY}`);
      p.text("your longest streak", PAD + numW + 30, 1610, `600 44px ${TEXT}`, chalk.muted);
    });
  });

  if (r.records > 0) {
    const gain = r.best_gain;
    add("records", `${plural(r.records, "record")}${gain ? `. Biggest jump: ${gain.name}` : ""}`, gold, (p) => {
      p.ctx.save();
      p.ctx.globalAlpha = p.at(0, 1);
      if (gain) trophy(p.ctx, W - 640, 110, 600, gold.track);
      else trophy(p.ctx, W / 2 - 390, 900, 780, gold.track);
      p.ctx.restore();
      p.headline("You broke", 270, 0.1);
      p.count(r.records, "", 680, 0.3, 460);
      p.headline(r.records === 1 ? "record" : "records", 850, 0.6, 170);
      if (gain) {
        p.note("Biggest jump in estimated one-rep max", 1050, 1.2);
        p.ctx.font = `700 110px ${DISPLAY}`;
        const lines = wrap(p.ctx, gain.name, ROOM, 2);
        lines.forEach((l, i) => p.rise(1.4, () => p.text(l, PAD, 1170 + i * 112, `700 110px ${DISPLAY}`)));
        const y = 1170 + (lines.length - 1) * 112 + 90;
        const [from, to] = [weight(gain.from_kg), weight(gain.to_kg)];
        const show = p.at(1.7, 0.9);
        if (show > 0) {
          p.bar(PAD, y, ROOM * (from / to), 90, gold.track, 16);
          p.bar(PAD, y + 110, ROOM * (from / to + (1 - from / to) * show), 90, C.canvas, 16);
          p.text(`Start ${from.toLocaleString("en-US")} ${unit}`, PAD + 28, y + 64, `700 60px ${DISPLAY}`, C.canvas);
          p.text(`Best ${to.toLocaleString("en-US")} ${unit}`, PAD + 28, y + 174, `700 60px ${DISPLAY}`, C.gold);
        }
        p.rise(2.4, () => p.text(`+${(Math.round((to - from) * 10) / 10).toLocaleString("en-US")} ${unit}`, PAD, y + 340, `700 130px ${DISPLAY}`));
      }
    });
  }

  add("standouts", `Heaviest day: ${r.biggest.title}. Longest workout: ${r.longest.title}`, slate, (p) => {
    p.headline("Days to remember", 280, 0.1, 150);
    const block = (y: number, start: number, name: string, value: string, title: string, date: string) => {
      p.bar(PAD, y, ROOM * p.at(start, 0.7), 8, assets.accent, 4);
      p.note(name, y + 90, start + 0.1);
      p.headline(value, y + 280, start + 0.2, 210, assets.accent);
      p.rise(start + 0.4, () => {
        p.ctx.font = `600 50px ${TEXT}`;
        const lines = wrap(p.ctx, title, ROOM, 2);
        lines.forEach((l, i) => p.text(l, PAD, y + 380 + i * 62, `600 50px ${TEXT}`, C.ink));
        p.text(dayName(date), PAD, y + 384 + lines.length * 62, `600 44px ${TEXT}`, C.muted);
      });
    };
    const mins = Math.round(r.longest.seconds / 60);
    const time = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
    if (r.biggest.volume_kg > 0) block(400, 0.4, "Most weight in one workout", `${num(weight(r.biggest.volume_kg))} ${unit}`, r.biggest.title, r.biggest.date);
    block(r.biggest.volume_kg > 0 ? 1050 : 400, 1.1, "Longest workout", time, r.longest.title, r.longest.date);
  });

  const food = r.nutrition;
  if (food && food.days >= 7) {
    add("nutrition", `You logged food on ${plural(food.days, "day")}, ${num(food.avg_kcal)} kcal a day on average`, chalk, (p) => {
      p.headline("You logged food on", 270, 0.1);
      p.count(food.days, "", 620, 0.3, 400, C.canvas);
      p.headline(food.days === 1 ? "day" : "days", 750, 0.6, 120);
      const facts: Array<[string, string]> = [
        ["kcal a day", num(food.avg_kcal)],
        ["protein a day", `${num(food.avg_protein_g)} g`],
      ];
      if (food.water_l > 0) facts.push(["water drunk", `${num(food.water_l)} L`]);
      const w = ROOM / facts.length;
      facts.forEach(([name, value], i) =>
        p.rise(0.9 + i * 0.15, () => {
          p.text(value, PAD + w * i, 970, `700 ${p.sizeFor(value, 130, w - 24)}px ${DISPLAY}`);
          p.text(name, PAD + w * i, 1030, `600 38px ${TEXT}`, chalk.muted);
        })
      );
      p.headline("On your plate most", 1230, 1.5, 84);
      food.foods.forEach((f, i) =>
        p.rise(1.7 + i * 0.15, () => {
          const y = 1290 + i * 126;
          p.bar(PAD, y, ROOM, 4, C.canvas, 0);
          const times = p.text(`${num(f.times)}×`, W - PAD, y + 86, `700 68px ${DISPLAY}`, C.canvas, "right");
          p.ctx.font = `600 48px ${TEXT}`;
          p.text(fit(p.ctx, f.name, ROOM - times - 40), PAD, y + 82, `600 48px ${TEXT}`);
        })
      );
    });
  }

  add("summary", `${person} in ${r.year}: ${plural(r.workouts, "workout")}, ${plural(hours, "hour")}, ${r.volume_kg > 0 ? `${num(weight(r.volume_kg))} ${unit}, ` : ""}${plural(r.records, "record")}`, slate, (p) => {
    p.ctx.font = `700 96px ${DISPLAY}`;
    const name = fit(p.ctx, person, ROOM);
    p.rise(0.1, () => p.text(name, PAD, 230, `700 96px ${DISPLAY}`));
    p.headline(`${r.year} in Iron`, 390, 0.2, 170, assets.accent);
    const cells: Array<[string, string, string]> = [
      ["Workouts", num(r.workouts), C.ink],
      ["Hours", num(hours), C.ink],
      r.volume_kg > 0
        ? [`Volume in ${unit}`, num(weight(r.volume_kg)), C.ink]
        : r.distance_km >= 1
          ? ["Kilometres", num(r.distance_km), C.ink]
          : ["Sets", num(r.sets), C.ink],
      ["Records", num(r.records), C.gold],
    ];
    cells.forEach(([label, value, color], i) =>
      p.rise(0.5 + i * 0.12, () => {
        const x = PAD + (i % 2) * (ROOM * 0.56);
        const y = 480 + Math.floor(i / 2) * 230;
        const room = i % 2 === 0 ? ROOM * 0.52 : ROOM * 0.44;
        p.text(label, x, y + 34, `600 38px ${TEXT}`, C.muted);
        p.text(value, x, y + 172, `700 ${p.sizeFor(value, 170, room)}px ${DISPLAY}`, color);
      })
    );
    const radius = 230;
    p.rise(1.1, () => drawPlate(p.ctx, figures, assets.accent, PAD + radius, 1210, radius));
    p.rise(1.3, () => {
      const x = PAD + radius * 2 + 50;
      p.text("Most trained", x, 1050, `600 38px ${TEXT}`, C.muted);
      split.slice(0, 3).forEach((g, i) => {
        p.text(g.name, x, 1130 + i * 84, `700 72px ${DISPLAY}`, i === 0 ? assets.accent : C.ink);
        p.text(`${Math.round((g.sets / splitTotal) * 100)}%`, W - PAD, 1130 + i * 84, `700 72px ${DISPLAY}`, C.muted, "right");
      });
      if (streak) p.text(`${num(r.longest_week_streak)} weeks in a row`, x, 1400, `700 60px ${DISPLAY}`, C.ink);
    });
    p.rise(1.6, () => {
      r.exercises.slice(0, 3).forEach((e, i) => {
        const y = 1500 + i * 82;
        p.bar(PAD, y, ROOM, 3, C.raised, 0);
        const w = p.text(plural(e.sets, "set"), W - PAD, y + 58, `700 50px ${DISPLAY}`, C.ink, "right");
        p.ctx.font = `600 42px ${TEXT}`;
        p.text(fit(p.ctx, e.name, ROOM - w - 30), PAD, y + 56, `600 42px ${TEXT}`, C.ink);
      });
    });
  });

  return pages;
}

/** The finished page as a 1080x1920 PNG, the size of a story. */
/** The finished page as a small JPEG data URL, for posts and previews. */
export function pageJpeg(page: YearPage, width: number): string {
  const full = document.createElement("canvas");
  full.width = W;
  full.height = H;
  page.draw(full.getContext("2d")!, DONE);
  const small = document.createElement("canvas");
  small.width = width;
  small.height = Math.round((width * H) / W);
  const ctx = small.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(full, 0, 0, small.width, small.height);
  return small.toDataURL("image/jpeg", 0.88);
}

export function pageImage(page: YearPage): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  page.draw(canvas.getContext("2d")!, DONE);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not draw the page"))), "image/png")
  );
}
