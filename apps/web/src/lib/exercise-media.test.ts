import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function load(channel?: "play" | "selfhost") {
  vi.resetModules();
  if (channel) vi.stubEnv("VITE_BUILD_CHANNEL", channel);
  return import("./exercise-media");
}

describe("resolveExerciseMedia build-channel policy", () => {
  it("self-host builds keep the bundled demo media", async () => {
    const { resolveExerciseMedia } = await load("selfhost");
    expect(resolveExerciseMedia("Barbell Bench Press", [], "barbell-bench-press").length).toBeGreaterThan(0);
  });

  it("play builds drop every third-party dataset URL", async () => {
    const { resolveExerciseMedia } = await load("play");
    expect(resolveExerciseMedia("Barbell Bench Press", [], "barbell-bench-press")).toEqual([]);
    expect(
      resolveExerciseMedia("Plank", ["https://cdn.jsdelivr.net/gh/RepDB/exercise-dataset@main/images/flat/x.webp"], "plank-xyz")
    ).toEqual([]);
  });

  it("play builds still show media the user supplied themselves", async () => {
    const { resolveExerciseMedia } = await load("play");
    const own = "https://gym.example.org/uploads/my-cable-curl.gif";
    expect(resolveExerciseMedia("My custom curl", [own], "my-custom-curl")).toEqual([own]);
  });
});
