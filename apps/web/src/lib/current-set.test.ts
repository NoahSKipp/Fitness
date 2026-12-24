import { describe, expect, it } from "vitest";
import { findCurrentSet } from "./current-set";

const ex = (done: Array<number | null>, superset_id: number | null = null) => ({
  superset_id,
  sets: done.map((t) => ({ is_completed: t !== null, completed_at: t === null ? null : new Date(t).toISOString() })),
});

describe("findCurrentSet", () => {
  it("starts with the first set and ends with null", () => {
    expect(findCurrentSet([ex([null, null]), ex([null])])).toEqual({ exerciseIndex: 0, setIndex: 0 });
    expect(findCurrentSet([ex([1, 2])])).toBeNull();
    expect(findCurrentSet([])).toBeNull();
  });
  it("stays on the exercise you are doing even if an earlier one is open", () => {
    expect(findCurrentSet([ex([null, null]), ex([5, null])])).toEqual({ exerciseIndex: 1, setIndex: 1 });
  });
  it("moves down the list, then wraps back to what was skipped", () => {
    expect(findCurrentSet([ex([null]), ex([5]), ex([null])])).toEqual({ exerciseIndex: 2, setIndex: 0 });
    expect(findCurrentSet([ex([null]), ex([5])])).toEqual({ exerciseIndex: 0, setIndex: 0 });
  });
  it("alternates supersets", () => {
    expect(findCurrentSet([ex([1, null], 0), ex([null, null], 0)])).toEqual({ exerciseIndex: 1, setIndex: 0 });
    expect(findCurrentSet([ex([1, null], 0), ex([2, null], 0)])).toEqual({ exerciseIndex: 0, setIndex: 1 });
  });
});
