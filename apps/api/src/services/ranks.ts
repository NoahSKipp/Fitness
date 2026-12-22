import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  RANK_LIFTS,
  RANK_LIFT_EXERCISES,
  rankFor,
  type RankLift,
  type RankResult,
} from "@anvil/shared";
import type { Database } from "../db/client.js";
import {
  bodyMetrics,
  exercises,
  personalRecords,
  users,
  workoutExercises,
  workoutSets,
  workouts,
} from "../db/schema.js";
import { normalizeExerciseName } from "./exercise-match.js";

/** Normalised names (EN + DE) that count for each lift when they appear as user-owned or imported exercises. */
const LIFT_ALIASES: Record<RankLift, string[]> = {
  squat: ["squat", "squat barbell", "barbell squat", "back squat", "barbell back squat", "high bar squat", "low bar squat", "kniebeuge", "kniebeuge langhantel", "langhantel kniebeuge"],
  bench: ["bench press", "bench press barbell", "barbell bench press", "flat bench press", "flat barbell bench press", "bankdrucken", "bankdrucken langhantel", "langhantel bankdrucken"],
  deadlift: ["deadlift", "deadlift barbell", "barbell deadlift", "conventional deadlift", "kreuzheben", "kreuzheben langhantel", "langhantel kreuzheben"],
  ohp: ["overhead press", "overhead press barbell", "barbell overhead press", "standing overhead press", "military press", "shoulder press barbell", "schulterdrucken langhantel", "langhantel schulterdrucken", "militarypress"],
  row: ["bent over row", "bent over row barbell", "barbell bent over row", "barbell row", "bent over barbell row", "langhantel rudern", "rudern langhantel", "vorgebeugtes rudern"],
};
const ALIAS_TO_LIFT = new Map<string, RankLift>(
  (Object.entries(LIFT_ALIASES) as Array<[RankLift, string[]]>).flatMap(([lift, list]) =>
    list.map((a) => [normalizeExerciseName(a), lift] as const)
  )
);

function plain(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const COMMON_EXCLUDE =
  "dumbbell|kurzhantel|machine|maschine|smith|multipresse|cable|kabel|band|kettlebell|assisted|single|einarmig|einbeinig|one arm|hex|trap bar|landmine";
const LIFT_RULES: Record<RankLift, { key: RegExp; exclude: RegExp }> = {
  squat: {
    key: /\b(squat|kniebeuge)\b/,
    exclude: new RegExp(`\\b(front|frontkniebeuge|goblet|split|bulgarian|bulgarische|hack|overhead|zercher|jefferson|sissy|pistol|wall|jump|belt|${COMMON_EXCLUDE})\\b`),
  },
  bench: {
    key: /\b(bench press|bankdrucken)\b/,
    exclude: new RegExp(`\\b(incline|decline|schrag|close|eng|reverse|floor|spoto|${COMMON_EXCLUDE})\\b`),
  },
  deadlift: {
    key: /\b(deadlift|kreuzheben)\b/,
    exclude: new RegExp(`\\b(romanian|rumanisches|rumanisch|rdl|stiff|straight|snatch|deficit|${COMMON_EXCLUDE})\\b`),
  },
  ohp: {
    key: /\b(overhead press|military press|shoulder press|schulterdrucken|schulterdrucken)\b/,
    exclude: new RegExp(`\\b(push|arnold|behind|landmine|${COMMON_EXCLUDE})\\b`),
  },
  row: {
    key: /\b(bent over row|barbell row|pendlay row|vorgebeugtes rudern|langhantel rudern|rudern langhantel)\b/,
    exclude: new RegExp(`\\b(seated|sitzend|t bar|upright|aufrechtes|${COMMON_EXCLUDE})\\b`),
  },
};

const BARE_NAME =
  /^(standing |stehend |flat |back |conventional |high bar |low bar |strict |competition )?(squat|kniebeuge|bench press|bankdrucken|deadlift|kreuzheben|overhead press|military press|shoulder press|schulterdrucken|bent over row|vorgebeugtes rudern|pendlay row)$/;

/** Which big lift (if any) an exercise name counts for, tolerant of mixed EN/DE import names. */
export function liftForName(name: string): RankLift | null {
  const exact = ALIAS_TO_LIFT.get(normalizeExerciseName(name));
  if (exact) return exact;
  const t = plain(name);
  for (const lift of RANK_LIFTS) {
    const r = LIFT_RULES[lift];
    if (!r.key.test(t) || r.exclude.test(t)) continue;
    // Equipment must be a barbell, or the name must be the bare lift (no equipment qualifier at all)
    if (/\b(barbell|langhantel|bb)\b/.test(t) || BARE_NAME.test(t)) return lift;
  }
  return null;
}

export interface RankSummary {
  sex: "male" | "female" | null;
  bodyweight_kg: number | null;
  /** Missing prerequisites; ranks cannot be computed until empty. */
  needs: Array<"sex" | "bodyweight">;
  lifts: Array<{ lift: RankLift; best_1rm_kg: number | null; rank: RankResult | null }>;
  selected: RankLift[];
}

export async function computeRanks(db: Database, userId: string): Promise<RankSummary> {
  const [u] = await db
    .select({ sex: users.sex, np: users.nutritionProfile, badges: users.profileBadges })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const sex = (u?.sex ?? u?.np?.sex ?? null) as "male" | "female" | null;
  const [bm] = await db
    .select({ w: bodyMetrics.weightKg })
    .from(bodyMetrics)
    .where(and(eq(bodyMetrics.userId, userId), sql`${bodyMetrics.weightKg} is not null`))
    .orderBy(desc(bodyMetrics.recordedDate), desc(bodyMetrics.recordedAt))
    .limit(1);
  const bodyweight = bm?.w ?? u?.np?.weight_kg ?? null;

  const names = RANK_LIFTS.flatMap((l) => RANK_LIFT_EXERCISES[l]);
  const exRows = await db
    .select({ id: exercises.id, name: exercises.name })
    .from(exercises)
    .where(and(isNull(exercises.userId), inArray(sql`lower(${exercises.name})`, names)));
  const idToLift = new Map<string, RankLift>();
  for (const e of exRows) {
    const lift = RANK_LIFTS.find((l) => RANK_LIFT_EXERCISES[l].includes(e.name.toLowerCase()));
    if (lift) idToLift.set(e.id, lift);
  }
  // The user's own exercises (e.g. created by an import) that are the same lift under another name
  const mine = await db
    .select({ id: exercises.id, name: exercises.name })
    .from(exercises)
    .where(eq(exercises.userId, userId));
  for (const e of mine) {
    const lift = liftForName(e.name);
    if (lift) idToLift.set(e.id, lift);
  }
  const best = new Map<RankLift, number>();
  if (idToLift.size > 0) {
    const prs = await db
      .select({ exerciseId: personalRecords.exerciseId, value: personalRecords.value })
      .from(personalRecords)
      .where(
        and(
          eq(personalRecords.userId, userId),
          eq(personalRecords.recordType, "best_1rm"),
          inArray(personalRecords.exerciseId, [...idToLift.keys()])
        )
      );
    for (const p of prs) {
      const lift = idToLift.get(p.exerciseId)!;
      if (p.value > (best.get(lift) ?? 0)) best.set(lift, p.value);
    }
  }

  // Imported workouts don't create personal records, so also read the logged sets themselves
  if (idToLift.size > 0) {
    const rows = await db
      .select({
        exerciseId: workoutExercises.exerciseId,
        est: sql<number>`max(${workoutSets.estimated1rmKg})`,
      })
      .from(workoutSets)
      .innerJoin(workoutExercises, eq(workoutSets.workoutExerciseId, workoutExercises.id))
      .innerJoin(workouts, eq(workoutExercises.workoutId, workouts.id))
      .where(
        and(
          eq(workouts.userId, userId),
          eq(workouts.status, "completed"),
          eq(workoutSets.isCompleted, true),
          sql`${workoutSets.setType} <> 'warmup'`,
          sql`${workoutSets.reps} between 1 and 12`,
          inArray(workoutExercises.exerciseId, [...idToLift.keys()])
        )
      )
      .groupBy(workoutExercises.exerciseId);
    for (const r of rows) {
      const lift = idToLift.get(r.exerciseId)!;
      const v = Number(r.est);
      if (Number.isFinite(v) && v > (best.get(lift) ?? 0)) best.set(lift, v);
    }
  }

  const needs: Array<"sex" | "bodyweight"> = [];
  if (!sex) needs.push("sex");
  if (!bodyweight) needs.push("bodyweight");
  return {
    sex,
    bodyweight_kg: bodyweight,
    needs,
    lifts: RANK_LIFTS.map((lift) => {
      const b = best.get(lift) ?? null;
      return {
        lift,
        best_1rm_kg: b,
        rank: b !== null && sex && bodyweight ? rankFor(lift, sex, bodyweight, b) : null,
      };
    }),
    selected: (u?.badges ?? []).filter((b): b is RankLift => (RANK_LIFTS as readonly string[]).includes(b)),
  };
}
