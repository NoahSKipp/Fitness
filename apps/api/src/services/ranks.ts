import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  RANK_LIFTS,
  RANK_LIFT_EXERCISES,
  rankFor,
  type RankLift,
  type RankResult,
} from "@anvil/shared";
import type { Database } from "../db/client.js";
import { bodyMetrics, exercises, personalRecords, users } from "../db/schema.js";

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
