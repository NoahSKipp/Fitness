import { Capacitor, registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";

const SystemBars = registerPlugin<{ setTheme(opts: { light: boolean }): Promise<void> }>("AnvilSystemBars");

export type ThemeMode = "dark" | "light" | "system";

export type CalorieDisplay = "bar" | "ring";

export interface Appearance {
  mode: ThemeMode;
  accent: string; // #rrggbb
  calories: CalorieDisplay;
}

export const DEFAULT_ACCENT = "#ff6a3d";
export const ACCENT_PRESETS: Array<{ id: string; label: string; color: string }> = [
  { id: "iron", label: "Hot iron", color: "#ff6a3d" },
  { id: "violet", label: "Violet", color: "#9d8cf6" },
  { id: "rose", label: "Rose", color: "#fb7185" },
  { id: "pink", label: "Pink", color: "#f472b6" },
  { id: "amber", label: "Amber", color: "#fbbf24" },
  { id: "lime", label: "Lime", color: "#a3e635" },
  { id: "emerald", label: "Emerald", color: "#34d399" },
  { id: "teal", label: "Teal", color: "#2dd4bf" },
  { id: "sky", label: "Sky", color: "#38bdf8" },
  { id: "blue", label: "Blue", color: "#6d8bff" },
];

const KEY = "anvil-appearance";
const MIGRATED_KEY = "anvil-accent-v2";
const HEX = /^#[0-9a-f]{6}$/i;

function load(): Appearance {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Appearance> | null;
    // Violet used to be the default. Move it to the new default once; picking it again sticks.
    if (!localStorage.getItem(MIGRATED_KEY)) {
      localStorage.setItem(MIGRATED_KEY, "1");
      if (raw?.accent?.toLowerCase() === "#9d8cf6") {
        raw.accent = DEFAULT_ACCENT;
        localStorage.setItem(KEY, JSON.stringify(raw));
      }
    }
    return {
      mode: raw?.mode === "light" || raw?.mode === "system" ? raw.mode : "dark",
      accent: raw?.accent && HEX.test(raw.accent) ? raw.accent.toLowerCase() : DEFAULT_ACCENT,
      calories: raw?.calories === "ring" ? "ring" : "bar",
    };
  } catch {
    return { mode: "dark", accent: DEFAULT_ACCENT, calories: "bar" };
  }
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function toHex([r, g, b]: [number, number, number]): string {
  return "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}
function mix(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function luminance([r, g, b]: [number, number, number]): number {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function resolveMode(mode: ThemeMode): "dark" | "light" {
  if (mode === "system") {
    return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return mode;
}

/** Sets the CSS variables and root attributes. Safe to call before React renders. */
export function applyAppearance(a: Appearance): void {
  const root = document.documentElement;
  const resolved = resolveMode(a.mode);
  const base = rgb(a.accent);
  const white: [number, number, number] = [255, 255, 255];
  const black: [number, number, number] = [0, 0, 0];
  const light = resolved === "light";
  // In light mode the accent doubles as text on white, so it needs more depth
  const accent = light && luminance(base) > 0.35 ? mix(base, black, 0.28) : base;
  const hover = light ? mix(accent, black, 0.12) : mix(accent, white, 0.14);
  const soft = light ? mix(accent, black, 0.3) : mix(accent, white, 0.32);
  const onAccent = luminance(accent) > 0.18 ? "#1b2023" : "#ffffff";
  root.style.setProperty("--color-accent", toHex(accent));
  root.style.setProperty("--color-accent-hover", toHex(hover));
  root.style.setProperty("--color-accent-soft", toHex(soft));
  root.style.setProperty("--color-on-accent", onAccent);
  root.dataset.theme = resolved;
  root.classList.toggle("dark", !light);
  root.style.colorScheme = light ? "light" : "dark";
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", light ? "#eef0ec" : "#1b2023");
  if (Capacitor.getPlatform() === "android") void SystemBars.setTheme({ light }).catch(() => {});
}

let state: Appearance = typeof localStorage !== "undefined" ? load() : { mode: "dark", accent: DEFAULT_ACCENT, calories: "bar" };
const listeners = new Set<() => void>();

export function getAppearance(): Appearance {
  return state;
}

export function setAppearance(patch: Partial<Appearance>): void {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* private mode */
  }
  applyAppearance(state);
  listeners.forEach((l) => l());
}

export function initAppearance(): void {
  applyAppearance(state);
  // Follow the phone's light/dark setting live when mode is "system"
  window.matchMedia?.("(prefers-color-scheme: light)").addEventListener?.("change", () => {
    if (state.mode === "system") {
      applyAppearance(state);
      listeners.forEach((l) => l());
    }
  });
}

/** The resolved accent plus weaker shades, as hex strings, for places that need real colors (SVG libs, charts). */
export function accentShades(a: Appearance): { accent: string; mid: string; dark: string; deep: string; onAccent: string } {
  const base = rgb(a.accent);
  const black: [number, number, number] = [0, 0, 0];
  const light = resolveMode(a.mode) === "light";
  const accent = light && luminance(base) > 0.35 ? mix(base, black, 0.28) : base;
  // Weaker shades fade towards the background, so less always looks like less
  const fade: [number, number, number] = light ? [255, 255, 255] : black;
  return {
    accent: toHex(accent),
    mid: toHex(mix(accent, fade, 0.38)),
    dark: toHex(mix(accent, fade, 0.55)),
    deep: toHex(mix(accent, fade, 0.68)),
    onAccent: luminance(accent) > 0.18 ? "#1b2023" : "#ffffff",
  };
}

export function useAccentShades() {
  const a = useAppearance();
  return accentShades(a);
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state
  );
}
