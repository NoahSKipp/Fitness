import { describe, expect, it } from "vitest";
import {
  brzycki1RM,
  calculatePlates,
  cmToIn,
  epley1RM,
  inToCm,
  kgToLb,
  lbToKg,
  mlToOz,
  ozToMl,
  rpeToRir,
  rirToRpe,
} from "@anvil/shared";
import { computeExercisePrCandidates } from "../services/pr-engine.js";

describe("Math utilities", () => {
  it("computes Epley and Brzycki 1RM accurately", () => {
    expect(epley1RM(100, 1)).toBe(100);
    expect(epley1RM(100, 10)).toBeCloseTo(133.33, 2);
    expect(epley1RM(0, 10)).toBe(0);
    expect(epley1RM(100, 0)).toBe(0);

    expect(brzycki1RM(100, 1)).toBe(100);
    expect(brzycki1RM(100, 10)).toBeCloseTo(133.33, 2);
    expect(brzycki1RM(80, 5)).toBeCloseTo(90, 2);
    // High rep fallback avoids division by zero
    expect(brzycki1RM(50, 37)).toBe(epley1RM(50, 37));
  });

  it("only uses the plates you have, even where heaviest-first would fall short", () => {
    const r = calculatePlates(60, 20, "kg", [15, 10]);
    expect(r.perSide).toEqual([{ plate: 10, count: 2 }]);
    expect(r.remainder).toBe(0);
    expect(calculatePlates(60, 20, "kg", []).remainder).toBe(40);
    expect(calculatePlates(1000, 20, "kg").achievableWeight).toBe(1000);
  });

  it("calculates barbell plates per side for kg and lb", () => {
    const resKg = calculatePlates(100, 20, "kg");
    expect(resKg.perSide).toEqual([
      { plate: 25, count: 1 },
      { plate: 15, count: 1 },
    ]);
    expect(resKg.achievableWeight).toBe(100);
    expect(resKg.remainder).toBe(0);

    const resLb = calculatePlates(225, 45, "lb");
    expect(resLb.perSide).toEqual([{ plate: 45, count: 2 }]);
    expect(resLb.achievableWeight).toBe(225);

    const subBar = calculatePlates(15, 20, "kg");
    expect(subBar.perSide).toEqual([]);
    expect(subBar.achievableWeight).toBe(20);

    const odd = calculatePlates(61, 20, "kg");
    expect(odd.achievableWeight).toBe(60);
    expect(odd.remainder).toBe(1);
  });

  it("converts units consistently", () => {
    expect(lbToKg(kgToLb(100))).toBeCloseTo(100, 0);
    expect(inToCm(cmToIn(180))).toBeCloseTo(180, 0);
    expect(ozToMl(mlToOz(1000))).toBeCloseTo(1000, -1);
    expect(rpeToRir(8.5)).toBe(1.5);
    expect(rirToRpe(2)).toBe(8);
  });
});

describe("PR Engine candidate logic", () => {
  it("excludes warmup and incomplete sets and detects all 4 PR types", () => {
    const candidates = computeExercisePrCandidates(
      [
        { id: "w1", setType: "warmup", weightKg: 200, reps: 5, isCompleted: true, trackingType: "weight_reps" },
        { id: "inc", setType: "normal", weightKg: 150, reps: 10, isCompleted: false, trackingType: "weight_reps" },
        { id: "s1", setType: "normal", weightKg: 100, reps: 8, isCompleted: true, trackingType: "weight_reps" },
        { id: "s2", setType: "failure", weightKg: 105, reps: 5, isCompleted: true, trackingType: "weight_reps" },
      ],
      {
        heaviest_weight: 100,
        best_1rm: 120,
        best_set_volume: 700,
        best_session_volume: 1200,
      }
    );

    const byType = new Map(candidates.map((c) => [c.recordType, c]));
    expect(byType.get("heaviest_weight")?.value).toBe(105);
    expect(byType.get("heaviest_weight")?.previousValue).toBe(100);
    expect(byType.get("best_1rm")?.value).toBeCloseTo(126.67, 2); // 100 * (1+8/30)
    expect(byType.get("best_set_volume")?.value).toBe(800);
    expect(byType.get("best_session_volume")?.value).toBe(1325); // 800 + 525
  });

  it("returns no PRs when historical marks are unbeaten", () => {
    const candidates = computeExercisePrCandidates(
      [{ id: "s1", setType: "normal", weightKg: 80, reps: 5, isCompleted: true, trackingType: "weight_reps" }],
      {
        heaviest_weight: 100,
        best_1rm: 120,
        best_set_volume: 800,
        best_session_volume: 2000,
      }
    );
    expect(candidates).toHaveLength(0);
  });
});
