import { describe, expect, it } from "vitest";
import { bestSet, cardFromPost, shareText } from "./share-card";
import { heavyAs, muscleSplit, shareVariants } from "./share-designs";
import type { SocialPost } from "./types";

const set = (weight_kg: number | null, reps: number | null, extra = {}) => ({
  set_type: "normal", weight_kg, reps, distance_km: null, duration_seconds: null, rpe: null, ...extra,
});
const workout = (patch: object = {}) =>
  ({
    id: "w", title: "Push", start_time: "2026-12-24T10:00:00Z", duration_seconds: 3600, total_volume_kg: 1400, total_sets: 2, pr_count: 1,
    exercises: [{ exercise_id: "b", name: "Bench Press", primary_muscle: "chest", image_urls: [], sets_count: 2, best_set_label: "",
      sets: [set(80, 10), set(100, 6, { prs: [{ record_type: "best_1rm", value: 120 }] })] }],
    ...patch,
  }) as unknown as NonNullable<SocialPost["workout"]>;
const ids = (w: ReturnType<typeof workout>) => shareVariants(cardFromPost("Push", w, "kg")).map((v) => v.id);

describe("share card", () => {
  it("offers only the designs a workout has data for", () => {
    expect(ids(workout())).toEqual(["summary", "muscles", "numbers", "exercises", "records", "split", "plates", "sticker"]);
    const samples = Array.from({ length: 20 }, () => ({ timestamp: "", bpm: 120 }));
    expect(ids(workout({ heart_rate_samples: samples, pr_count: 0, total_volume_kg: 0 }))).toEqual(
      ["summary", "muscles", "numbers", "exercises", "split", "heart", "sticker"]);
  });

  it("picks the heaviest working set and writes the workout as text", () => {
    expect(bestSet([set(140, 1, { set_type: "warmup" }), set(80, 10), set(100, 6)], "kg")).toBe("100 kg × 6");
    expect(shareText(cardFromPost("Push", workout(), "kg"))).toContain("Bench Press: 80 kg × 10  ·  100 kg × 6 (PR: 1RM 120 kg)");
  });

  it("groups muscles and compares weights", () => {
    expect(muscleSplit({ lats: 3, traps: 2, chest: 4 })).toEqual([{ name: "Back", sets: 5 }, { name: "Chest", sets: 4 }]);
    expect(heavyAs(100)).toBeNull();
    expect(heavyAs(12598)).toBe("About as heavy as a city bus");
    expect(heavyAs(2805)).toBe("About as heavy as 2 small cars");
  });
});
