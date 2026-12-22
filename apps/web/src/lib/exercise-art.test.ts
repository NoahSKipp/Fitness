import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exerciseArtFolder, exerciseArtFrames } from "./exercise-art";
import { SEED_EXERCISES } from "../../../api/src/db/exercises-data";

describe("exercise art", () => {
  it("maps seeded exercises to bundled frames", () => {
    let mapped = 0;
    for (const ex of SEED_EXERCISES) {
      const folder = exerciseArtFolder({ slug: ex.slug, name: ex.name });
      if (!folder) continue;
      mapped++;
      for (const url of exerciseArtFrames(folder)) {
        expect(existsSync(`public${url}`), url).toBe(true);
      }
    }
    expect(mapped).toBeGreaterThan(100);
  });

  it("matches custom exercises by name and ignores unknown ones", () => {
    expect(exerciseArtFolder({ name: "Pec Deck" })).toBe("pec-deck");
    expect(exerciseArtFolder({ name: "Underwater basket weaving" })).toBeNull();
  });

  it("ships the licence files next to the art", () => {
    expect(existsSync("public/exercise-art/LICENSE-ASSETS")).toBe(true);
    expect(existsSync("public/exercise-art/ATTRIBUTION.md")).toBe(true);
  });
});
