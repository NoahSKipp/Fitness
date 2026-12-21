import { describe, expect, it } from "vitest";
import { parseHevyCsv } from "../services/hevy-csv.js";
import { hevyWorkoutsToCsv, fetchHevyWorkouts } from "../services/hevy-api.js";

const H =
  "title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe";

describe("Hevy CSV repair", () => {
  it("handles unquoted commas in description and notes (extra columns)", () => {
    const csv = [
      H,
      '"Push","2024-03-01T10:00:00Z","2024-03-01T11:00:00Z","Felt good, strong, slept well","Bench Press (Barbell)","","slow eccentric, pause, tempo",0,"normal",80,5,,,8',
      'Push,2024-03-01T10:00:00Z,2024-03-01T11:00:00Z,Felt good, strong, slept well,Bench Press (Barbell),,slow eccentric, pause, tempo,1,normal,82.5,5,,,',
      '"Legs","2024-03-02T10:00:00Z","2024-03-02T11:00:00Z","","Squat (Barbell)","","",0,"normal",100,5,,,',
    ].join("\n");
    const w = parseHevyCsv(csv);
    expect(w).toHaveLength(2);
    const push = w.find((x) => x.title === "Push")!;
    expect(push.description).toBe("Felt good, strong, slept well");
    expect(push.exercises[0].exerciseTitle).toBe("Bench Press (Barbell)");
    expect(push.exercises[0].sets).toHaveLength(2);
    expect(push.exercises[0].sets[1].weightKg).toBe(82.5);
    expect(push.exercises[0].notes).toBe("slow eccentric, pause, tempo");
  });

  it("converts Hevy API workouts to importable CSV", () => {
    const csv = hevyWorkoutsToCsv([
      {
        title: "Pull, heavy",
        description: "ok, fine",
        start_time: "2024-04-01T08:00:00Z",
        end_time: "2024-04-01T09:00:00Z",
        exercises: [
          {
            title: "Deadlift (Barbell)",
            notes: "belt, chalk",
            superset_id: null,
            sets: [
              { type: "warmup", weight_kg: 60, reps: 5 },
              { type: "normal", weight_kg: 140, reps: 3, rpe: 9 },
            ],
          },
          { title: "Run", sets: [{ distance_meters: 5000, duration_seconds: 1500 }] },
        ],
      },
    ]);
    const w = parseHevyCsv(csv);
    expect(w).toHaveLength(1);
    expect(w[0].title).toBe("Pull, heavy");
    expect(w[0].exercises[0].sets[0].setType).toBe("warmup");
    expect(w[0].exercises[0].sets[1].rpe).toBe(9);
    expect(w[0].exercises[1].sets[0].distanceKm).toBe(5);
  });

  it("pages through the Hevy API and reports bad keys", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      calls.push(url);
      const page = Number(new URL(url).searchParams.get("page"));
      return new Response(JSON.stringify({ page, page_count: 3, workouts: [{ title: `W${page}`, start_time: "2024-01-0" + page + "T10:00:00Z", exercises: [] }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const list = await fetchHevyWorkouts("abcdefgh-key", fake);
    expect(list.map((x) => x.title)).toEqual(["W1", "W2", "W3"]);
    const denied = (async () => new Response("no", { status: 401 })) as unknown as typeof fetch;
    await expect(fetchHevyWorkouts("bad-key-xxxx", denied)).rejects.toThrow(/rejected the API key/);
  });
});

import { buildExerciseMatcher } from "../services/exercise-match.js";

describe("exercise name matching", () => {
  const lib = [
    "Barbell Bench Press",
    "Barbell Bent-Over Row",
    "Conventional Deadlift",
    "Barbell Back Squat",
    "Pull-Up",
    "Dumbbell Shoulder Press",
    "Seated Cable Row",
    "Barbell Bicep Curl",
  ].map((name, i) => ({ id: String(i), name }));
  const match = buildExerciseMatcher(lib);
  it("maps Hevy-style names onto library exercises", () => {
    expect(match("Bench Press (Barbell)")?.name).toBe("Barbell Bench Press");
    expect(match("Bent Over Row (Barbell)")?.name).toBe("Barbell Bent-Over Row");
    expect(match("Pull Up")?.name).toBe("Pull-Up");
    expect(match("Shoulder Press (Dumbbell)")?.name).toBe("Dumbbell Shoulder Press");
    expect(match("Seated Cable Row (Cable)")?.name).toBe("Seated Cable Row");
    expect(match("Bicep Curl (Barbell)")?.name).toBe("Barbell Bicep Curl");
    expect(match("barbell bench press")?.name).toBe("Barbell Bench Press");
  });
  it("does not invent matches", () => {
    expect(match("Iso-Lateral Chest Press (Machine)")).toBeNull();
    expect(match("Milon X Lat Pulldown")).toBeNull();
  });
});
