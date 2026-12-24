import type { FastifyBaseLogger } from "fastify";
import { getDb } from "../db/client.js";
import { notifications } from "../db/schema.js";

/**
 * Tells someone that another athlete followed them, or liked or commented on their post.
 * A failure is only logged: the like or comment itself has already been saved.
 */
export async function notify(
  entry: Omit<typeof notifications.$inferInsert, "id" | "createdAt" | "readAt">,
  log: FastifyBaseLogger
): Promise<void> {
  if (entry.userId === entry.actorId) return;
  try {
    await getDb().insert(notifications).values(entry);
  } catch (err) {
    log.error({ err }, "Could not store notification");
  }
}
