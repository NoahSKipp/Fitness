import { eq, sql } from "drizzle-orm";
import { getConfig } from "../config.js";
import { getDb } from "../db/client.js";
import { users } from "../db/schema.js";

/**
 * Whether a new account becomes administrator.
 * Anyone can type any address into the sign-up form, so an address from ADMIN_EMAILS only counts
 * when Google or Authentik confirmed it, or while the server has no administrator yet.
 */
export async function newAccountIsAdmin(email: string, emailConfirmed: boolean): Promise<boolean> {
  const list = getConfig()
    .ADMIN_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const listed = list.includes(email.trim().toLowerCase());
  if (listed && emailConfirmed) return true;
  const db = getDb();
  if (list.length > 0) {
    if (!listed) return false;
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.isAdmin, true));
    return n === 0;
  }
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(users);
  return n === 0;
}
