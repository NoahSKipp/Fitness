import { and, eq, inArray, or } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { friendships, userBlocks } from "../db/schema.js";

/**
 * Everyone the viewer must not see, or who must not see the viewer:
 * people they blocked plus people who blocked them. Blocking is symmetric in
 * effect (neither side sees the other's posts, comments or profile) but only
 * the blocker can lift it.
 */
export async function getBlockedPeerIds(userId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ blockerId: userBlocks.blockerId, blockedId: userBlocks.blockedId })
    .from(userBlocks)
    .where(or(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, userId)));
  const ids = new Set<string>();
  for (const r of rows) ids.add(r.blockerId === userId ? r.blockedId : r.blockerId);
  return Array.from(ids);
}

export async function isBlockedEitherWay(a: string, b: string): Promise<boolean> {
  const rows = await getDb()
    .select({ blockerId: userBlocks.blockerId })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)),
        and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a))
      )
    )
    .limit(1);
  return rows.length > 0;
}

/** Removing a friendship in both directions is part of blocking someone. */
export async function severFriendship(a: string, b: string): Promise<void> {
  await getDb()
    .delete(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
        and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a))
      )
    );
}

export function excludeIds<T extends { id: string }>(rows: T[], blocked: string[]): T[] {
  if (blocked.length === 0) return rows;
  const set = new Set(blocked);
  return rows.filter((r) => !set.has(r.id));
}

export { inArray };
