import { describe, expect, it } from "vitest";
import { ART_IDS, exerciseArtFolder, exerciseArtFrames } from "./exercise-art";
import artMap from "./exercise-art-map.json";
import { SEED_EXERCISES } from "../../../api/src/db/exercises-data";

describe("exercise art", () => {
  it("maps most seeded exercises to a known RepDB id", () => {
    let mapped = 0;
    for (const ex of SEED_EXERCISES) {
      const id = exerciseArtFolder({ slug: ex.slug, name: ex.name });
      if (!id) continue;
      mapped++;
      expect(ART_IDS, `${ex.slug} -> ${id}`).toContain(id);
    }
    expect(mapped).toBeGreaterThan(100);
  });

  it("returns start+peak frames, or a single frame for holds", () => {
    const two = exerciseArtFrames("bench-press");
    expect(two).toHaveLength(2);
    expect(two[0]).toMatch(/bench-press\/start\.webp$/);
    expect(two[1]).toMatch(/bench-press\/peak\.webp$/);
    expect(exerciseArtFrames("90-90-hold")).toHaveLength(1);
  });

  it("matches custom exercises by name and ignores unknown ones", () => {
    expect(exerciseArtFolder({ name: "Pec Deck" })).toBe("pec-deck");
    expect(exerciseArtFolder({ name: "Underwater basket weaving" })).toBeNull();
  });

  it("only references the pinned RepDB commit", () => {
    expect(artMap.pin).toMatch(/^[0-9a-f]{40}$/);
  });
});
