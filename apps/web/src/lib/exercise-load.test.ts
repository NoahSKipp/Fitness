import { describe, expect, it } from "vitest";
import { loadView } from "./exercise-load";

describe("loadView", () => {
  it("adds a machine's own weight to what you type", () => {
    const v = loadView({ start_weight_kg: 46, plate_sides: 2 }, "machine", "kg");
    expect(v.toTotalKg(120)).toBe(166);
    expect(v.show(166)).toBe(120);
    expect(v.show(40)).toBe(0);
  });
  it("round-trips in pounds and with odd weights", () => {
    const lb = loadView({ start_weight_kg: 4.3, plate_sides: 0 }, "machine", "lb");
    for (const x of [0, 45, 102.5, 265]) expect(lb.show(lb.toTotalKg(x))).toBe(x);
    const kg = loadView({ start_weight_kg: 5.5, plate_sides: 0 }, "other", "kg");
    expect(kg.toTotalKg(12.5)).toBe(18);
  });
  it("keeps bars as a total and knows the usual bar", () => {
    const v = loadView(undefined, "barbell", "kg");
    expect([v.start, v.sides, v.adds, v.toTotalKg(100)]).toEqual([20, 2, false, 100]);
    expect(loadView({ start_weight_kg: 15, plate_sides: 2 }, "barbell", "kg").toTotalKg(60)).toBe(60);
    expect(loadView(undefined, "ez_bar", "kg").sides).toBe(0);
  });
  it("changes nothing for exercises without a saved weight", () => {
    const v = loadView(undefined, "dumbbell", "kg");
    expect([v.sides, v.adds, v.show(30), v.toTotalKg(30)]).toEqual([0, false, 30, 30]);
  });
});
