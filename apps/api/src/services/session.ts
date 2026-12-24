import type { FastifyInstance, FastifyReply } from "fastify";
import { eq, sql } from "drizzle-orm";
import { getDb } from "../db/client.js";
import { users } from "../db/schema.js";

type SessionUser = Pick<typeof users.$inferSelect, "id" | "email" | "sessionVersion">;

/** Signs someone in. Browsers also get the token as a cookie. */
export function startSession(app: FastifyInstance, reply: FastifyReply, user: SessionUser, cookie = true): string {
  const token = app.jwt.sign({ sub: user.id, email: user.email, sv: user.sessionVersion }, { expiresIn: "30d" });
  if (cookie) {
    reply.setCookie("anvil_token", token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: reply.request.protocol === "https",
      maxAge: 60 * 60 * 24 * 30,
    });
  }
  return token;
}

/** Makes every token handed out so far useless. */
export async function endAllSessions(userId: string, also: Partial<typeof users.$inferInsert> = {}) {
  const [user] = await getDb()
    .update(users)
    .set({ ...also, sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();
  return user;
}
