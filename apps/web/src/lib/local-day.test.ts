import { afterEach, describe, expect, it, vi } from "vitest";
import { todayIsoDate } from "@anvil/shared";
import { workoutStartDay, workoutTime } from "./local-day";

const zone = process.env.TZ;
afterEach(() => {
  vi.useRealTimers();
  process.env.TZ = zone;
});

describe("local day", () => {
  it("uses the date where the device is, not the UTC date", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T02:00:00Z"));
    process.env.TZ = "America/Bogota";
    expect(todayIsoDate()).toBe("2026-12-25");
    process.env.TZ = "Europe/Berlin";
    expect(todayIsoDate()).toBe("2026-12-26");
  });

  it("keeps a workout on the day it took place after flying home", () => {
    process.env.TZ = "Europe/Berlin";
    const w = { start_time: "2026-12-26T02:00:00Z", end_time: null, time_zone: "America/Bogota" };
    expect(workoutStartDay(w)).toBe("2026-12-25");
    expect(workoutTime(w.start_time, w, { hour: "2-digit", hourCycle: "h23" }, "en-GB")).toContain("21");
    expect(workoutStartDay({ ...w, time_zone: null })).toBe("2026-12-26");
    expect(workoutStartDay({ ...w, time_zone: "Nowhere/Else" })).toBe("2026-12-26");
  });
});
