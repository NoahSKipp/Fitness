import { describe, expect, it } from "vitest";
import { defaultRotation, resolveRotation, skipSlot, startAtSlot } from "./rotation";
import type { RoutineRotation } from "./types";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const rot = (slots: Array<string | null>, anchor = "2026-12-14", extra: Partial<RoutineRotation> = {}): RoutineRotation => ({
  ...defaultRotation([], anchor),
  slots: slots.map((routine_id) => ({ routine_id })),
  anchor_date: anchor,
  ...extra,
});
const dates = (...d: string[]) => new Set(d);

describe("routine rotation", () => {
  it("starts at the first slot and waits for the workout", () => {
    const s = resolveRotation(rot([A, B]), dates(), "2026-12-14")!;
    expect(s.currentRoutineId).toBe(A);
    expect(s.doneToday).toBe(false);
  });

  it("moves on once today's workout is logged", () => {
    const s = resolveRotation(rot([A, B]), dates("2026-12-14"), "2026-12-14")!;
    expect(s.doneToday).toBe(true);
    expect(s.currentRoutineId).toBe(B);
  });

  it("does not skip a missed workout", () => {
    const s = resolveRotation(rot([A, B]), dates(), "2026-12-17")!;
    expect(s.currentRoutineId).toBe(A);
  });

  it("rest days pass with the calendar and show up as next", () => {
    const r = rot([A, null, B]);
    const doneMon = resolveRotation(r, dates("2026-12-14"), "2026-12-14")!;
    expect(doneMon.isRest).toBe(true);
    expect(doneMon.nextRoutineId).toBe(B);
    const tue = resolveRotation(r, dates("2026-12-14"), "2026-12-15")!;
    expect(tue.isRest).toBe(true);
    expect(tue.nextIsRest).toBe(false);
    const wed = resolveRotation(r, dates("2026-12-14"), "2026-12-16")!;
    expect(wed.currentRoutineId).toBe(B);
  });

  it("wraps around the cycle", () => {
    const s = resolveRotation(rot([A, B]), dates("2026-12-14", "2026-12-15"), "2026-12-16")!;
    expect(s.currentRoutineId).toBe(A);
  });

  it("resets weekly to the first workout", () => {
    const r = rot([A, B, A, B], "2026-12-14", { reset: { enabled: true, type: "weekly", weekday: 0, idle_days: 7 } });
    // Mon 14 A, Tue 15 B, then nothing until Mon 21 (cursor would be at A->index 2 on its own)
    const s = resolveRotation(r, dates("2026-12-14", "2026-12-15"), "2026-12-21")!;
    expect(s.currentIndex).toBe(0);
    expect(s.resetToday).toBe(true);
    const off = resolveRotation({ ...r, reset: { ...r.reset, enabled: false } }, dates("2026-12-14", "2026-12-15"), "2026-12-21")!;
    expect(off.currentIndex).toBe(2);
  });

  it("resets after idle days", () => {
    const r = rot([A, B, A], "2026-12-14", { reset: { enabled: true, type: "idle", weekday: 0, idle_days: 5 } });
    const s = resolveRotation(r, dates("2026-12-14"), "2026-12-24")!; // idle on slot 1 for 10 days
    expect(s.currentIndex).toBe(0);
  });

  it("skip advances from today", () => {
    const r = rot([A, B]);
    const st = resolveRotation(r, dates(), "2026-12-14")!;
    const next = skipSlot(r, st, "2026-12-14");
    expect(resolveRotation(next, dates(), "2026-12-14")!.currentRoutineId).toBe(B);
  });

  it("skip and pick-a-slot do not double count a workout already logged today", () => {
    const r = rot([A, B, A]);
    const done = dates("2026-12-14");
    const st = resolveRotation(r, done, "2026-12-14")!; // done today, current = B
    const skipped = skipSlot(r, st, "2026-12-14");
    const after = resolveRotation(skipped, done, "2026-12-14")!;
    expect(after.currentIndex).toBe(2);
    const picked = startAtSlot(r, st, 0, "2026-12-14");
    expect(resolveRotation(picked, done, "2026-12-14")!.currentIndex).toBe(0);
  });
});
