import { describe, expect, it } from "vitest";
import { loadView } from "./exercise-load";

describe("loadView", () => {
  it("adds a machine's own weight to what you type", () => {
    const v = loadView({ start_weight_kg: 46 }, "kg");
    expect(v.toTotalKg(120)).toBe(166);
    expect(v.show(166)).toBe(120);
    expect(v.show(40)).toBe(0);
  });
  it("round-trips in pounds and with odd weights", () => {
    const lb = loadView({ start_weight_kg: 4.3 }, "lb");
    for (const x of [0, 45, 102.5, 265]) expect(lb.show(lb.toTotalKg(x))).toBe(x);
    const kg = loadView({ start_weight_kg: 5.5 }, "kg");
    expect(kg.toTotalKg(12.5)).toBe(18);
  });
  it("changes nothing for exercises without a saved weight", () => {
    const v = loadView(undefined, "kg");
    expect([v.adds, v.show(30), v.toTotalKg(30)]).toEqual([false, 30, 30]);
  });
});
