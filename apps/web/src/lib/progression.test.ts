import { describe, expect, it } from "vitest";
import { defaultRepRange, e1rmFromSet, repsAtWeight, suggestProgression, type ProgressionSession } from "./progression";

const day = 86_400_000;
const NOW = Date.parse("2026-12-22T12:00:00Z");
const session = (daysAgo: number, sets: Array<[number, number] | [number, number, number | null]>): ProgressionSession => ({
  performed_at: new Date(NOW - daysAgo * day).toISOString(),
  sets: sets.map(([w, r, rpe]) => ({ weight_kg: w, reps: r, rpe: (rpe as number | null | undefined) ?? null, set_type: "normal", is_completed: true })),
});
const base = { unit: "kg" as const, repRange: { min: 5, max: 8 }, step: 2.5, now: NOW };

describe("progression engine", () => {
  it("e1RM counts reps in reserve", () => {
    expect(e1rmFromSet(100, 5, 10)).toBeCloseTo(100 * (1 + 5 / 30), 5);
    expect(e1rmFromSet(100, 5, 8)).toBeGreaterThan(e1rmFromSet(100, 5, 10));
    expect(repsAtWeight(e1rmFromSet(100, 8, 8), 100, 2)).toBe(8);
  });

  it("returns null with no history", () => {
    expect(suggestProgression({ ...base, sessions: [] })).toBeNull();
  });

  it("adds load when every set hits the top of the range", () => {
    const s = suggestProgression({ ...base, sessions: [session(3, [[100, 8, 8], [100, 8, 8.5], [100, 8, 9]])] })!;
    expect(s.action).toBe("increase");
    expect(s.weight).toBe(102.5);
    expect(s.reps).toBeGreaterThanOrEqual(5);
    expect(s.reps).toBeLessThanOrEqual(8);
  });

  it("counts steps from a machine's own weight", () => {
    const s = suggestProgression({ ...base, base: 46, sessions: [session(3, [[166, 8, 8], [166, 8, 8.5]])] })!;
    expect(s.action).toBe("increase");
    expect(Number.isInteger((s.weight - 46) / 2.5)).toBe(true);
    expect(s.weight).toBeGreaterThan(166);
  });

  it("adds a rep at the same load when inside the range", () => {
    const s = suggestProgression({ ...base, sessions: [session(3, [[100, 7, 8], [100, 6, 8.5], [100, 6, 9]])] })!;
    expect(s.action).toBe("add_reps");
    expect(s.weight).toBe(100);
    expect(s.reps).toBe(7);
  });

  it("holds the load instead of jumping when the top reps were a grind", () => {
    const s = suggestProgression({ ...base, sessions: [session(3, [[100, 8, 9.5], [100, 8, 10]])] })!;
    expect(s.action).toBe("add_reps");
    expect(s.weight).toBe(100);
  });

  it("deloads after two sessions under the minimum reps", () => {
    const s = suggestProgression({ ...base, sessions: [session(3, [[100, 4, 10]]), session(7, [[100, 4, 10]])] })!;
    expect(s.action).toBe("deload");
    expect(s.weight).toBe(90);
  });

  it("reduces the start load after a long layoff", () => {
    const s = suggestProgression({ ...base, sessions: [session(50, [[100, 6, 8]])] })!;
    expect(s.weight).toBeLessThan(100);
    expect(s.reasons[0]).toMatch(/days since/);
  });

  it("flags a plateau after four sessions without e1RM gain", () => {
    const sessions = [session(3, [[100, 6, 8]]), session(7, [[100, 6, 8]]), session(10, [[100, 6, 8]]), session(14, [[100, 6, 8]]), session(18, [[100, 6, 8]])];
    const s = suggestProgression({ ...base, sessions })!;
    expect(s.status).toBe("stalled");
  });

  it("works in pounds with a 5 lb step", () => {
    const s = suggestProgression({ unit: "lb", repRange: { min: 6, max: 10 }, step: 5, now: NOW, sessions: [session(3, [[100, 10, 8], [100, 10, 8]])] })!;
    expect(s.action).toBe("increase");
    expect(s.weight % 5).toBeCloseTo(0, 5);
  });

  it("picks sensible default rep ranges", () => {
    expect(defaultRepRange("biceps", "dumbbell")).toEqual({ min: 10, max: 15 });
    expect(defaultRepRange("quads", "barbell")).toEqual({ min: 5, max: 8 });
    expect(defaultRepRange("chest", "machine")).toEqual({ min: 6, max: 10 });
  });
});
