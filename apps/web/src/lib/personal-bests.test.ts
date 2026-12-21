import { describe, expect, it } from "vitest";
import { detectLivePr } from "./personal-bests";
import type { WorkoutExercise } from "./types";

type Sets = WorkoutExercise["sets"];
const set = (
  i: number,
  weight: number | null,
  reps: number | null,
  done = false,
  type: "normal" | "warmup" = "normal"
): Sets[number] => ({
  set_index: i,
  set_type: type,
  weight_kg: weight,
  reps,
  distance_km: null,
  duration_seconds: null,
  rpe: null,
  is_completed: done,
});

const stored = {
  heaviest_weight: { value: 100 },
  best_1rm: { value: 120 },
  best_set_volume: { value: 900 },
};

describe("detectLivePr", () => {
  it("flags a heavier set than the stored heaviest weight", () => {
    const sets = [set(0, 105, 5, true)];
    expect(detectLivePr(sets, 0, stored, undefined)?.kind).toBe("heaviest_weight");
  });

  it("is silent for ordinary sets below every record", () => {
    const sets = [set(0, 90, 8, true)];
    expect(detectLivePr(sets, 0, stored, undefined)).toBeNull();
  });

  it("never counts warm-up sets", () => {
    const sets = [set(0, 200, 5, true, "warmup")];
    expect(detectLivePr(sets, 0, stored, undefined)).toBeNull();
  });

  it("does not celebrate the very first time an exercise is logged", () => {
    const sets = [set(0, 60, 10, true)];
    expect(detectLivePr(sets, 0, {}, undefined)).toBeNull();
    expect(detectLivePr(sets, 0, undefined, undefined)).toBeNull();
  });

  it("only fires once per improvement within a session", () => {
    const sets = [set(0, 105, 5, true), set(1, 105, 5, true)];
    // second identical set ties the session best: not a new record
    expect(detectLivePr(sets, 1, stored, undefined)).toBeNull();
  });

  it("uses the previous-session ghost values when the inputs are empty", () => {
    const sets = [set(0, null, null, true)];
    const hit = detectLivePr(sets, 0, stored, { weight_kg: 110, reps: 3 });
    expect(hit?.kind).toBe("heaviest_weight");
    expect(hit?.value).toBe(110);
  });

  it("detects a 1RM PR at a lighter weight with more reps", () => {
    // 95 x 10 => Epley ~126.7 > 120, weight below 100, volume 950 > 900 so check 1RM wins first
    const sets = [set(0, 95, 10, true)];
    const hit = detectLivePr(sets, 0, stored, undefined);
    expect(hit?.kind).toBe("best_1rm");
  });
});
