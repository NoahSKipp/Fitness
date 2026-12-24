import { describe, expect, it } from "vitest";
import { heavyThing } from "./card-kit";
import { dayPart, versus } from "./year-review";

const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0);

describe("year in review", () => {
  it("names the time of day most workouts start in", () => {
    expect(dayPart(hours({ 6: 5, 18: 4 })).name).toBe("Early bird");
    expect(dayPart(hours({ 23: 2, 1: 2, 12: 3 })).name).toBe("Night owl");
  });

  it("compares with the year before only when there is one", () => {
    expect(versus(110, 100, 2026)).toBe("10% more than in 2025");
    expect(versus(80, 100, 2026)).toBe("20% less than in 2025");
    expect(versus(100, 100, 2026)).toBe("The same as in 2025");
    expect(versus(1000, 100, 2026)).toBe("10.0 times as much as in 2025");
    expect(versus(100, undefined, 2026)).toBeNull();
    expect(versus(0, 0, 2026)).toBeNull();
  });

  it("finds something about as heavy, never far off", () => {
    expect(heavyThing(100)).toBeNull();
    expect(heavyThing(1_650_000)?.name).toBe("3 space rockets");
    const weights = [160, 220, 500, 1200, 2300, 5500, 8000, 12000, 30000, 60000, 140000, 550000];
    const arts = ["gorilla", "motorcycle", "horse", "car", "rhino", "elephant", "trex", "bus", "whale", "locomotive", "blueWhale", "rocket"];
    for (let kg = 150; kg < 5_000_000; kg *= 1.07) {
      const t = heavyThing(kg)!;
      expect(Math.abs(weights[arts.indexOf(t.art)] * t.count - kg) / kg).toBeLessThan(0.2);
    }
  });
});
