import { registerPlugin } from "@capacitor/core";
import { isNativeIos } from "./platform";

const Native = registerPlugin<{ play(opts: { kind: HapticKind | "rest" }): Promise<void> }>("AnvilHaptics");

/** iPhone web views have no Vibration API. Returns false everywhere else. */
export function nativeHaptic(kind: HapticKind | "rest"): boolean {
  if (!isNativeIos()) return false;
  void Native.play({ kind }).catch(() => {});
  return true;
}

/**
 * Tiny haptic vocabulary. Uses the Vibration API (works in Android WebView and
 * Chrome); silently no-ops where unsupported. Users who ask the OS for reduced
 * motion get no vibration patterns beyond a single light tick.
 */
type HapticKind = "tap" | "success" | "pr" | "warn";

const PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 12,
  success: [18, 40, 28],
  pr: [30, 50, 30, 50, 80],
  warn: [40, 60, 40],
};

export function haptic(kind: HapticKind = "tap"): void {
  if (nativeHaptic(kind)) return;
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    navigator.vibrate(reduced ? 10 : PATTERNS[kind]);
  } catch {
    // ignore unsupported vibration
  }
}
