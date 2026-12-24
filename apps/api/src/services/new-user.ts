import { getDb } from "../db/client.js";
import { nutritionGoals, users } from "../db/schema.js";

/** Creates the account together with its default, training and rest day nutrition targets. */
export async function createUser(values: typeof users.$inferInsert): Promise<typeof users.$inferSelect> {
  return getDb().transaction(async (tx) => {
    const [created] = await tx.insert(users).values(values).returning();
    const userId = created.id;
    await tx.insert(nutritionGoals).values([
      { userId, dayType: "default", caloriesKcal: 2200, proteinG: 165, carbsG: 220, fatG: 73, fiberG: 30, sugarG: 50, sodiumMg: 2300, waterMl: 3000 },
      { userId, dayType: "training", caloriesKcal: 2500, proteinG: 175, carbsG: 280, fatG: 75, fiberG: 35, sugarG: 60, sodiumMg: 2500, waterMl: 3500 },
      { userId, dayType: "rest", caloriesKcal: 2000, proteinG: 165, carbsG: 170, fatG: 72, fiberG: 30, sugarG: 45, sodiumMg: 2200, waterMl: 2800 },
    ]);
    return created;
  });
}
