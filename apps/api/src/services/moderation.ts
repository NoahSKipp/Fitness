import { and, eq, inArray, isNotNull, ne, or } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { friendships, userBlocks, users } from "../db/schema.js";

/**
 * Everyone the viewer must not see, or who must not see the viewer:
 * people they blocked plus people who blocked them. Blocking is symmetric in
 * effect (neither side sees the other's posts, comments or profile) but only
 * the blocker can lift it. Accounts suspended by an administrator are hidden the same way.
 */
export async function getBlockedPeerIds(userId: string): Promise<string[]> {
  const rows = await getDb()
    .select({ blockerId: userBlocks.blockerId, blockedId: userBlocks.blockedId })
    .from(userBlocks)
    .where(or(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, userId)));
  const ids = new Set<string>();
  for (const r of rows) ids.add(r.blockerId === userId ? r.blockedId : r.blockerId);
  const suspended = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(and(isNotNull(users.suspendedAt), ne(users.id, userId)));
  for (const u of suspended) ids.add(u.id);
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
  if (rows.length > 0) return true;
  const suspended = await getDb()
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.id, [a, b]), isNotNull(users.suspendedAt)))
    .limit(1);
  return suspended.length > 0;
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
