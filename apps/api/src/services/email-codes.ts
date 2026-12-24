import crypto from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { getConfig } from "../config.js";
import { getDb } from "../db/client.js";
import { emailCodes } from "../db/schema.js";

type Kind = "sign_up" | "password_reset";
export const CODE_MINUTES = 15;
const MAX_ATTEMPTS = 5;

// With a key, so that six digits can't be worked out from a copy of the database
const hashCode = (id: string, code: string) =>
  crypto.createHmac("sha256", getConfig().JWT_SECRET).update(`${id}:${code}`).digest("hex");

/**
 * A code for one email address. The returned ticket stays in the app that asked: the code alone,
 * or a code asked for by someone else, is worth nothing.
 */
export async function createCode(kind: Kind, email: string, payload: Record<string, string> | null = null) {
  const db = getDb();
  await db.delete(emailCodes).where(lt(emailCodes.expiresAt, new Date()));
  const ticket = crypto.randomUUID();
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  await db.insert(emailCodes).values({
    id: ticket,
    kind,
    email,
    codeHash: hashCode(ticket, code),
    payload,
    expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
  });
  return { ticket, code };
}

/** Works once, and only for a few tries. */
export async function redeemCode(kind: Kind, ticket: string, code: string) {
  const db = getDb();
  const [row] = await db
    .update(emailCodes)
    .set({ attempts: sql`${emailCodes.attempts} + 1` })
    .where(
      and(
        eq(emailCodes.id, ticket),
        eq(emailCodes.kind, kind),
        gt(emailCodes.expiresAt, new Date()),
        lt(emailCodes.attempts, MAX_ATTEMPTS)
      )
    )
    .returning();
  if (!row || !crypto.timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(hashCode(ticket, code)))) return null;
  const [used] = await db.delete(emailCodes).where(eq(emailCodes.id, ticket)).returning();
  return used ?? null;
}
