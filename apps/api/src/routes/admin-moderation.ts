import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, ilike, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { challenges, contentReports, postComments, postPhotos, trainingBreaks, users, workoutPosts } from "../db/schema.js";
import { endAllSessions } from "../services/session.js";
import { requireAdmin } from "./admin-foods.js";

const WHAT = "reports and accounts";
const Target = z.enum(["user", "post", "comment", "challenge"]);
type Target = z.infer<typeof Target>;

const serialize = (u: typeof users.$inferSelect) => ({
  id: u.id,
  email: u.email,
  display_name: u.displayName,
  username: u.username,
  avatar_url: u.avatarUrl,
  bio: u.bio,
  is_admin: u.isAdmin,
  created_at: u.createdAt.toISOString(),
  suspended_at: u.suspendedAt?.toISOString() ?? null,
  suspended_reason: u.suspendedReason,
});

export const adminModerationRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const schema = (summary: string) => ({ tags: ["Admin"], summary, security: [{ bearerAuth: [] }] });
  const session = app.authenticate([], { jwtOnly: true });

  const close = (where: ReturnType<typeof and>, status: "resolved" | "dismissed") =>
    getDb()
      .update(contentReports)
      .set({ status, resolvedAt: new Date() })
      .where(and(eq(contentReports.status, "open"), where));
  const about = (type: Target, id: string) => and(eq(contentReports.targetType, type), eq(contentReports.targetId, id));

  app.get(
    "/reports",
    { preHandler: [session], schema: schema("Admin-only: open reports, one entry per reported profile, post, comment or challenge") },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      const db = getDb();
      const rows = await db
        .select({ report: contentReports, reporter: users.displayName })
        .from(contentReports)
        .innerJoin(users, eq(users.id, contentReports.reporterId))
        .where(eq(contentReports.status, "open"))
        .orderBy(desc(contentReports.createdAt))
        .limit(300);
      const ids = (type: Target) => rows.filter((r) => r.report.targetType === type).map((r) => r.report.targetId);
      const authorIds = rows.map((r) => r.report.targetUserId).filter((id): id is string => id !== null);
      const [posts, photos, comments, authors, reportedChallenges] = await Promise.all([
        db.select().from(workoutPosts).where(inArray(workoutPosts.id, ids("post"))),
        db.select().from(postPhotos).where(inArray(postPhotos.postId, ids("post"))).orderBy(postPhotos.position),
        db.select().from(postComments).where(inArray(postComments.id, ids("comment"))),
        db.select().from(users).where(inArray(users.id, authorIds)),
        db.select({ id: challenges.id, title: challenges.title }).from(challenges).where(inArray(challenges.id, ids("challenge"))),
      ]);

      const groups = new Map<string, ReturnType<typeof describe>>();
      const describe = ({ report: r }: (typeof rows)[number]) => {
        const post = posts.find((p) => p.id === r.targetId);
        const author = authors.find((a) => a.id === r.targetUserId);
        return {
          target_type: r.targetType,
          target_id: r.targetId,
          author: author ? serialize(author) : null,
          // Null when it has been deleted in the meantime
          content:
            r.targetType === "post"
              ? post
                ? {
                    text: [post.title, post.caption].filter(Boolean).join("\n"),
                    photo_url: post.photoUrl,
                    photo_urls: [
                      ...(post.photoUrl ? [post.photoUrl] : []),
                      ...photos.filter((p) => p.postId === post.id).map((p) => p.photoUrl),
                    ],
                  }
                : null
              : r.targetType === "comment"
                ? comments.filter((c) => c.id === r.targetId).map((c) => ({ text: c.content, photo_url: null }))[0] ?? null
                : r.targetType === "challenge"
                  ? reportedChallenges.filter((c) => c.id === r.targetId).map((c) => ({ text: c.title, photo_url: null }))[0] ?? null
                  : author
                  ? { text: author.bio ?? "", photo_url: author.avatarUrl }
                  : null,
          reports: [] as Array<{ reason: string; details: string | null; reporter: string; created_at: string }>,
        };
      };
      for (const row of rows) {
        const key = `${row.report.targetType}:${row.report.targetId}`;
        if (!groups.has(key)) groups.set(key, describe(row));
        groups.get(key)!.reports.push({
          reason: row.report.reason,
          details: row.report.details,
          reporter: row.reporter,
          created_at: row.report.createdAt.toISOString(),
        });
      }
      return { items: [...groups.values()] };
    }
  );

  const Params = z.object({ type: Target, id: z.uuid() });

  app.post(
    "/dismiss/:type/:id",
    { preHandler: [session], schema: { ...schema("Admin-only: close the reports about something without acting"), params: Params } },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      await close(about(request.params.type, request.params.id), "dismissed");
      return { ok: true };
    }
  );

  app.delete(
    "/content/:type/:id",
    {
      preHandler: [session],
      schema: { ...schema("Admin-only: remove a post, comment or challenge, or the photo and bio of a profile"), params: Params },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      const db = getDb();
      const { type, id } = request.params;
      if (type === "post") {
        const [post] = await db.delete(workoutPosts).where(eq(workoutPosts.id, id)).returning({ breakId: workoutPosts.breakId });
        // The same words are on the profile
        if (post?.breakId) await db.update(trainingBreaks).set({ reason: null }).where(eq(trainingBreaks.id, post.breakId));
      }
      else if (type === "challenge") await db.delete(challenges).where(eq(challenges.id, id));
      else if (type === "comment") await db.delete(postComments).where(eq(postComments.id, id));
      else {
        await db.update(users).set({ avatarUrl: null, bio: null, updatedAt: new Date() }).where(eq(users.id, id));
        await db.update(trainingBreaks).set({ reason: null }).where(eq(trainingBreaks.userId, id));
      }
      await close(about(type, id), "resolved");
      request.log.info({ admin: request.auth.userId, type, id }, "content removed by an administrator");
      return { ok: true };
    }
  );

  app.get(
    "/users",
    {
      preHandler: [session],
      schema: {
        ...schema("Admin-only: find accounts; without a search the suspended ones"),
        querystring: z.object({ q: z.string().trim().max(100).default("") }),
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      const like = `%${request.query.q.replace(/[\\%_]/g, "\\$&")}%`;
      const rows = await getDb()
        .select()
        .from(users)
        .where(
          request.query.q
            ? or(ilike(users.email, like), ilike(users.displayName, like), ilike(users.username, like))
            : isNotNull(users.suspendedAt)
        )
        .orderBy(sql`${users.suspendedAt} desc nulls last`, desc(users.createdAt))
        .limit(50);
      return { users: rows.map(serialize) };
    }
  );

  const UserParams = z.object({ id: z.uuid() });

  app.post(
    "/users/:id/suspend",
    {
      preHandler: [session],
      schema: {
        ...schema("Admin-only: lock an account, sign it out everywhere and hide it from everyone"),
        params: UserParams,
        body: z.object({ reason: z.string().trim().max(300).default("") }),
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      const [target] = await getDb().select().from(users).where(eq(users.id, request.params.id)).limit(1);
      if (!target) return reply.code(404).send({ error: "not_found", message: "Account not found." });
      if (target.isAdmin) {
        return reply.code(403).send({ error: "is_admin", message: "Administrators can't be suspended." });
      }
      const updated = await endAllSessions(target.id, { suspendedAt: new Date(), suspendedReason: request.body.reason || null });
      await close(eq(contentReports.targetUserId, target.id), "resolved");
      request.log.info({ admin: request.auth.userId, user: target.id }, "account suspended");
      return reply.send({ user: serialize(updated) });
    }
  );

  app.delete(
    "/users/:id/suspend",
    { preHandler: [session], schema: { ...schema("Admin-only: lift a suspension"), params: UserParams } },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      const [updated] = await getDb()
        .update(users)
        .set({ suspendedAt: null, suspendedReason: null, updatedAt: new Date() })
        .where(eq(users.id, request.params.id))
        .returning();
      if (!updated) return reply.code(404).send({ error: "not_found", message: "Account not found." });
      return reply.send({ user: serialize(updated) });
    }
  );
};
