import { describe, expect, it } from "vitest";
import { challengeTime, exercisesText, goalInput, ordinal, raceText, scoreText } from "./challenges";
import type { Challenge } from "./types";

const race = (scores: Record<string, number>, metric = "workouts") =>
  ({
    metric,
    status: "active",
    standings: Object.entries(scores)
      .sort((a, b) => b[1] - a[1])
      .map(([user_id, score]) => ({ user_id, display_name: user_id, score })),
  }) as unknown as Challenge;

describe("challenges", () => {
  it("writes scores with their unit", () => {
    expect(scoreText("workouts", 1, "kg")).toBe("1 workout");
    expect(scoreText("one_rm_gain", 7.5, "kg")).toBe("7.5 kg");
    expect(scoreText("one_rm_gain", 10, "lb")).toBe("22 lb");
    expect(scoreText("one_rm_gain_pct", 12.5, "kg")).toBe("12.5%");
    expect(scoreText("duration", 5400, "kg")).toBe("1 h 30 min");
    expect(scoreText("exercise_time", 45, "kg")).toBe("45 s");
    expect(scoreText("something_new", 3, "kg")).toBe("3");
  });

  it("stores goals in the unit of the scores", () => {
    expect(goalInput("duration", "kg").store(20)).toBe(72000);
    expect(goalInput("one_rm", "lb").store(220)).toBeCloseTo(99.79, 1);
  });

  it("says where a challenge is in time", () => {
    const c = { start_date: "2026-03-01", end_date: "2026-03-10" };
    expect(challengeTime(c, "2026-02-28").text).toBe("Starts tomorrow");
    expect(challengeTime(c, "2026-03-01")).toEqual({ text: "9 days left", done: 0 });
    expect(challengeTime(c, "2026-03-10")).toEqual({ text: "Last day", done: 0.9 });
    expect(challengeTime(c, "2026-03-12").text).toBe("Ended 2 days ago");
  });

  it("compares with the nearest rival", () => {
    expect(raceText(race({ Ana: 9, Tom: 6, me: 5, Kim: 1 }), "me", "kg")).toBe("1 workout behind Tom");
    expect(raceText(race({ me: 5, Kim: 1 }), "me", "kg")).toBe("4 workouts ahead of Kim");
    expect(raceText(race({ me: 5, Kim: 5 }), "me", "kg")).toBe("Level with Kim");
    expect(raceText(race({ me: 0, Kim: 0 }), "me", "kg")).toBe("Nobody has scored yet");
    expect(raceText(race({ me: 5 }), "me", "kg")).toBeNull();
  });

  it("names places and exercises", () => {
    expect([1, 2, 3, 4, 11, 22, 113].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "22nd", "113th"]);
    const names = (...n: string[]) => exercisesText({ exercises: n.map((name) => ({ id: name, name })) });
    expect(names()).toBeNull();
    expect(names("Squat", "Bench")).toBe("Squat and Bench");
    expect(names("Squat", "Bench", "Row", "Dip")).toBe("Squat, Bench and 2 more");
  });
});
