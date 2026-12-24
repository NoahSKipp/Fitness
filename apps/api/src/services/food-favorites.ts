import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { foodFavorites, foods } from "../db/schema.js";

type Food = typeof foods.$inferSelect;

/** Shared foods belong to everyone, so whether one is a favorite is kept per person. */
export async function withFavorites(userId: string, rows: Food[]): Promise<Food[]> {
  const shared = rows.filter((f) => f.userId === null).map((f) => f.id);
  if (shared.length === 0) return rows;
  const mine = await getDb()
    .select({ id: foodFavorites.foodId })
    .from(foodFavorites)
    .where(and(eq(foodFavorites.userId, userId), inArray(foodFavorites.foodId, shared)));
  const set = new Set(mine.map((m) => m.id));
  return rows.map((f) => (f.userId === null ? { ...f, isFavorite: set.has(f.id) } : f));
}

export async function setSharedFavorite(userId: string, foodId: string, on: boolean): Promise<void> {
  const db = getDb();
  if (on) await db.insert(foodFavorites).values({ userId, foodId }).onConflictDoNothing();
  else await db.delete(foodFavorites).where(and(eq(foodFavorites.userId, userId), eq(foodFavorites.foodId, foodId)));
}
