import { describe, expect, it } from "vitest";
import { SEED_EXERCISES } from "../../../../api/src/db/exercises-data";
import { animationFor } from "./classify";
import { sample, solve } from "./rig";

const NO_ANIMATION = new Set(["swimming", "other-activity"]);

describe("exercise animations", () => {
  it("covers every seeded exercise except open-water and generic activities", () => {
    const missing = SEED_EXERCISES.filter((e) => !NO_ANIMATION.has(e.slug) && !animationFor(e)).map((e) => e.slug);
    expect(missing).toEqual([]);
  });

  it("every keyframe solves to finite coordinates above the floor line", () => {
    for (const e of SEED_EXERCISES) {
      const a = animationFor(e);
      if (!a || a.view !== "side") continue;
      for (let ms = 0; ms < 6000; ms += 97) {
        const s = solve(sample(a.keys, ms, a.moveMs ?? 1100));
        for (const v of Object.values(s)) {
          expect(Number.isFinite(v[0]) && Number.isFinite(v[1]), e.slug).toBe(true);
        }
        expect(Math.max(s.ankle[1], s.toe[1]), `${e.slug} sinks below the floor`).toBeLessThan(268);
      }
    }
  });

  it("falls back to name rules for custom exercises", () => {
    expect(animationFor({ name: "Cable Hammer Curl" })).not.toBeNull();
    expect(animationFor({ name: "Weighted Dips" })).not.toBeNull();
    expect(animationFor({ name: "Underwater basket weaving" })).toBeNull();
  });
});
