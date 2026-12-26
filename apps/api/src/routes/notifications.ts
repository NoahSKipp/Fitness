import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { challenges, friendships, notifications, postComments, users, workoutPosts } from "../db/schema.js";
import { getBlockedPeerIds } from "../services/moderation.js";
import { announceChallengeResults } from "../services/challenges.js";
import { announceYearReview } from "../services/year-review.js";

/** Everything addressed to this user, except from people blocked in either direction. */
async function mine(userId: string) {
  const blocked = await getBlockedPeerIds(userId);
  return and(
    eq(notifications.userId, userId),
    blocked.length > 0 ? notInArray(notifications.actorId, blocked) : undefined
  );
}

async function countUnread(where: Awaited<ReturnType<typeof mine>>): Promise<number> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(and(where, isNull(notifications.readAt)));
  return row?.n ?? 0;
}

export const notificationRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Notifications"],
        summary: "Follows, follow requests, likes, comments and challenges, newest first",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(50),
          unread: z.enum(["true", "false"]).default("false"),
        }),
      },
    },
    async (request) => {
      const me = request.auth.userId;
      await announceYearReview(me);
      await announceChallengeResults(me);
      const where = await mine(me);
      const rows = await getDb()
        .select({
          id: notifications.id,
          type: notifications.type,
          createdAt: notifications.createdAt,
          readAt: notifications.readAt,
          friendshipId: notifications.friendshipId,
          postId: notifications.postId,
          year: notifications.year,
          place: notifications.place,
          challengeId: notifications.challengeId,
          challengeTitle: challenges.title,
          postTitle: workoutPosts.title,
          comment: postComments.content,
          commentId: notifications.commentId,
          actorId: users.id,
          displayName: users.displayName,
          username: users.username,
          avatarUrl: users.avatarUrl,
        })
        .from(notifications)
        .innerJoin(users, eq(notifications.actorId, users.id))
        .leftJoin(workoutPosts, eq(notifications.postId, workoutPosts.id))
        .leftJoin(challenges, eq(notifications.challengeId, challenges.id))
        .leftJoin(postComments, eq(notifications.commentId, postComments.id))
        .where(request.query.unread === "true" ? and(where, isNull(notifications.readAt)) : where)
        .orderBy(desc(notifications.createdAt))
        .limit(request.query.limit);

      const actorIds = [...new Set(rows.map((r) => r.actorId))];
      const following = new Map(
        actorIds.length === 0
          ? []
          : (
              await getDb()
                .select({ id: friendships.addresseeId, status: friendships.status })
                .from(friendships)
                .where(and(eq(friendships.requesterId, me), inArray(friendships.addresseeId, actorIds)))
            ).map((f) => [f.id, f.status] as const)
      );

      return {
        unread_count: await countUnread(where),
        notifications: rows.map((r) => ({
          id: r.id,
          type: r.type,
          created_at: r.createdAt.toISOString(),
          read: r.readAt !== null,
          friendship_id: r.friendshipId,
          post: r.postId ? { id: r.postId, title: r.postTitle ?? "Workout" } : null,
          comment: r.comment,
          comment_id: r.commentId,
          year: r.year,
          challenge: r.challengeId ? { id: r.challengeId, title: r.challengeTitle ?? "Challenge" } : null,
          place: r.place,
          /** Whether you follow this person: accepted, pending or not at all. */
          following: following.get(r.actorId) ?? null,
          actor: { id: r.actorId, display_name: r.displayName, username: r.username, avatar_url: r.avatarUrl },
        })),
      };
    }
  );

  app.get(
    "/unread-count",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Notifications"],
        summary: "Number of unread notifications",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      await announceYearReview(request.auth.userId);
      await announceChallengeResults(request.auth.userId);
      return { unread_count: await countUnread(await mine(request.auth.userId)) };
    }
  );

  app.post(
    "/read",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Notifications"],
        summary: "Mark the given notifications as read",
        security: [{ bearerAuth: [] }],
        body: z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
      },
    },
    async (request) => {
      await getDb()
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(notifications.userId, request.auth.userId),
            inArray(notifications.id, request.body.ids),
            isNull(notifications.readAt)
          )
        );
      return { unread_count: await countUnread(await mine(request.auth.userId)) };
    }
  );
};
