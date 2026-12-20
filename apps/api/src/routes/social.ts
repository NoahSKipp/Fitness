import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, gte, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  exercises,
  friendships,
  personalRecords,
  postComments,
  postLikes,
  routineExercises,
  routines,
  routineSets,
  users,
  workoutExercises,
  workoutPosts,
  workouts,
  workoutSets,
} from "../db/schema.js";
import { getDb } from "../db/client.js";

function serializePublicUser(u: {
  id: string;
  displayName: string;
  username: string | null;
  bio: string | null;
  avatarUrl: string | null;
}) {
  return {
    id: u.id,
    display_name: u.displayName,
    username: u.username,
    bio: u.bio,
    avatar_url: u.avatarUrl,
  };
}

async function getAcceptedFriendIds(userId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({
      requesterId: friendships.requesterId,
      addresseeId: friendships.addresseeId,
    })
    .from(friendships)
    .where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId))
      )
    );
  const ids = new Set<string>();
  for (const r of rows) {
    ids.add(r.requesterId === userId ? r.addresseeId : r.requesterId);
  }
  return Array.from(ids);
}

async function enrichPosts(
  postRows: Array<typeof workoutPosts.$inferSelect>,
  viewerId: string
) {
  if (postRows.length === 0) return [];
  const db = getDb();

  const authorIds = Array.from(new Set(postRows.map((p) => p.userId)));
  const authorRows = await db
    .select({
      id: users.id,
      displayName: users.displayName,
      username: users.username,
      bio: users.bio,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(inArray(users.id, authorIds));
  const authorMap = new Map(authorRows.map((a) => [a.id, serializePublicUser(a)]));

  const postIds = postRows.map((p) => p.id);
  const likeRows = await db
    .select({ postId: postLikes.postId, userId: postLikes.userId })
    .from(postLikes)
    .where(inArray(postLikes.postId, postIds));
  const likeCounts = new Map<string, number>();
  const likedByMe = new Set<string>();
  for (const l of likeRows) {
    likeCounts.set(l.postId, (likeCounts.get(l.postId) ?? 0) + 1);
    if (l.userId === viewerId) likedByMe.add(l.postId);
  }

  const commentRows = await db
    .select({
      id: postComments.id,
      postId: postComments.postId,
      userId: postComments.userId,
      content: postComments.content,
      createdAt: postComments.createdAt,
      displayName: users.displayName,
      username: users.username,
      avatarUrl: users.avatarUrl,
    })
    .from(postComments)
    .innerJoin(users, eq(postComments.userId, users.id))
    .where(inArray(postComments.postId, postIds))
    .orderBy(desc(postComments.createdAt));

  const commentCounts = new Map<string, number>();
  const recentComments = new Map<
    string,
    Array<{
      id: string;
      content: string;
      created_at: string;
      author: { id: string; display_name: string; username: string | null; avatar_url: string | null };
    }>
  >();
  for (const c of commentRows) {
    commentCounts.set(c.postId, (commentCounts.get(c.postId) ?? 0) + 1);
    const list = recentComments.get(c.postId) ?? [];
    if (list.length < 3) {
      list.push({
        id: c.id,
        content: c.content,
        created_at: c.createdAt.toISOString(),
        author: {
          id: c.userId,
          display_name: c.displayName,
          username: c.username,
          avatar_url: c.avatarUrl,
        },
      });
      recentComments.set(c.postId, list);
    }
  }

  const workoutIds = postRows
    .map((p) => p.workoutId)
    .filter((id): id is string => Boolean(id));

  const workoutMap = new Map<
    string,
    {
      id: string;
      title: string;
      duration_seconds: number;
      total_volume_kg: number;
      total_sets: number;
      pr_count: number;
      exercises: Array<{
        exercise_id: string;
        name: string;
        primary_muscle: string;
        image_urls: string[];
        sets_count: number;
        best_set_label: string;
      }>;
    }
  >();

  if (workoutIds.length > 0) {
    const wRows = await db
      .select()
      .from(workouts)
      .where(inArray(workouts.id, workoutIds));

    const prRows = await db
      .select({ workoutId: personalRecords.workoutId })
      .from(personalRecords)
      .where(inArray(personalRecords.workoutId, workoutIds));
    const prCountMap = new Map<string, number>();
    for (const pr of prRows) {
      prCountMap.set(pr.workoutId, (prCountMap.get(pr.workoutId) ?? 0) + 1);
    }

    const weRows = await db
      .select({
        id: workoutExercises.id,
        workoutId: workoutExercises.workoutId,
        exerciseId: workoutExercises.exerciseId,
        orderIndex: workoutExercises.orderIndex,
        name: exercises.name,
        primaryMuscle: exercises.primaryMuscle,
        imageUrls: exercises.imageUrls,
      })
      .from(workoutExercises)
      .innerJoin(exercises, eq(workoutExercises.exerciseId, exercises.id))
      .where(inArray(workoutExercises.workoutId, workoutIds))
      .orderBy(workoutExercises.orderIndex);

    const weIds = weRows.map((we) => we.id);
    const setRows =
      weIds.length > 0
        ? await db
            .select()
            .from(workoutSets)
            .where(inArray(workoutSets.workoutExerciseId, weIds))
        : [];

    const setsByWe = new Map<string, Array<typeof workoutSets.$inferSelect>>();
    for (const s of setRows) {
      const list = setsByWe.get(s.workoutExerciseId) ?? [];
      list.push(s);
      setsByWe.set(s.workoutExerciseId, list);
    }

    const exByWorkout = new Map<
      string,
      Array<{
        exercise_id: string;
        name: string;
        primary_muscle: string;
        image_urls: string[];
        sets_count: number;
        best_set_label: string;
      }>
    >();

    for (const we of weRows) {
      const sets = (setsByWe.get(we.id) ?? []).filter((s) => s.isCompleted);
      const working = sets.length > 0 ? sets : setsByWe.get(we.id) ?? [];
      let bestLabel = "";
      let bestScore = -1;
      for (const s of working) {
        const w = s.weightKg ?? 0;
        const r = s.reps ?? 0;
        const score = w * (r || 1) + r;
        if (score > bestScore) {
          bestScore = score;
          if (s.distanceKm !== null && s.distanceKm !== undefined) {
            bestLabel = `${s.distanceKm} km`;
          } else if (s.weightKg !== null && s.weightKg !== undefined && s.weightKg > 0 && r > 0) {
            bestLabel = `${s.weightKg}kg × ${r}`;
          } else if (r > 0) {
            bestLabel = `${r} reps`;
          } else if (s.durationSeconds) {
            bestLabel = `${s.durationSeconds}s`;
          }
        }
      }
      const list = exByWorkout.get(we.workoutId) ?? [];
      list.push({
        exercise_id: we.exerciseId,
        name: we.name,
        primary_muscle: we.primaryMuscle,
        image_urls: we.imageUrls ?? [],
        sets_count: working.length,
        best_set_label: bestLabel,
      });
      exByWorkout.set(we.workoutId, list);
    }

    for (const w of wRows) {
      workoutMap.set(w.id, {
        id: w.id,
        title: w.title,
        duration_seconds: w.durationSeconds,
        total_volume_kg: Math.round(w.totalVolumeKg),
        total_sets: w.totalSets,
        pr_count: prCountMap.get(w.id) ?? 0,
        exercises: exByWorkout.get(w.id) ?? [],
      });
    }
  }

  return postRows.map((p) => ({
    id: p.id,
    title: p.title,
    caption: p.caption,
    photo_url: p.photoUrl,
    visibility: p.visibility,
    created_at: p.createdAt.toISOString(),
    author: authorMap.get(p.userId) ?? {
      id: p.userId,
      display_name: "Athlete",
      username: null,
      bio: null,
      avatar_url: null,
    },
    workout: p.workoutId ? workoutMap.get(p.workoutId) ?? null : null,
    like_count: likeCounts.get(p.id) ?? 0,
    liked_by_me: likedByMe.has(p.id),
    comment_count: commentCounts.get(p.id) ?? 0,
    recent_comments: (recentComments.get(p.id) ?? []).reverse(),
  }));
}

export const socialRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/feed",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Get workout social feed (friends, all public, or mine)",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          scope: z.enum(["friends", "all", "mine"]).default("friends"),
          limit: z.coerce.number().int().min(1).max(50).default(20),
          offset: z.coerce.number().int().min(0).default(0),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const me = request.auth.userId;
      const { scope, limit, offset } = request.query;
      const friendIds = await getAcceptedFriendIds(me);

      let whereCond;
      if (scope === "mine") {
        whereCond = eq(workoutPosts.userId, me);
      } else if (scope === "all") {
        const visibleParts = [
          eq(workoutPosts.userId, me),
          eq(workoutPosts.visibility, "public"),
        ];
        if (friendIds.length > 0) {
          visibleParts.push(
            and(
              inArray(workoutPosts.userId, friendIds),
              inArray(workoutPosts.visibility, ["public", "friends"])
            )!
          );
        }
        whereCond = or(...visibleParts);
      } else {
        const visibleParts = [eq(workoutPosts.userId, me)];
        if (friendIds.length > 0) {
          visibleParts.push(
            and(
              inArray(workoutPosts.userId, friendIds),
              inArray(workoutPosts.visibility, ["public", "friends"])
            )!
          );
        }
        whereCond = or(...visibleParts);
      }

      const rows = await db
        .select()
        .from(workoutPosts)
        .where(whereCond)
        .orderBy(desc(workoutPosts.createdAt))
        .limit(limit)
        .offset(offset);

      const posts = await enrichPosts(rows, me);
      return { posts };
    }
  );

  app.post(
    "/posts",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Create or update a social workout post",
        security: [{ bearerAuth: [] }],
        body: z.object({
          workout_id: z.uuid().nullable().optional(),
          title: z.string().min(1).max(200),
          caption: z.string().max(1500).nullable().optional(),
          photo_url: z.string().max(1_200_000).nullable().optional(),
          visibility: z.enum(["friends", "public", "private"]).default("friends"),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const b = request.body;

      if (b.workout_id) {
        const [ownedWorkout] = await db
          .select({ id: workouts.id })
          .from(workouts)
          .where(and(eq(workouts.id, b.workout_id), eq(workouts.userId, me)))
          .limit(1);
        if (!ownedWorkout) {
          return reply.code(404).send({ error: "not_found", message: "Workout not found." });
        }

        const [existing] = await db
          .select()
          .from(workoutPosts)
          .where(eq(workoutPosts.workoutId, b.workout_id))
          .limit(1);
        if (existing) {
          const [updated] = await db
            .update(workoutPosts)
            .set({
              title: b.title.trim(),
              caption: b.caption?.trim() || null,
              photoUrl: b.photo_url ?? existing.photoUrl,
              visibility: b.visibility,
            })
            .where(eq(workoutPosts.id, existing.id))
            .returning();
          const [enriched] = await enrichPosts([updated], me);
          return reply.send({ post: enriched });
        }
      }

      const [created] = await db
        .insert(workoutPosts)
        .values({
          userId: me,
          workoutId: b.workout_id ?? null,
          title: b.title.trim(),
          caption: b.caption?.trim() || null,
          photoUrl: b.photo_url ?? null,
          visibility: b.visibility,
        })
        .returning();

      const [enriched] = await enrichPosts([created], me);
      return reply.code(201).send({ post: enriched });
    }
  );

  app.delete(
    "/posts/:id",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Delete one of your workout posts",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(workoutPosts)
        .where(
          and(
            eq(workoutPosts.id, request.params.id),
            eq(workoutPosts.userId, request.auth.userId)
          )
        )
        .returning({ id: workoutPosts.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Post not found." });
      }
      return { ok: true, id: deleted.id };
    }
  );

  app.post(
    "/posts/:id/like",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Toggle like on a workout post",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const postId = request.params.id;

      const [post] = await db
        .select({ id: workoutPosts.id })
        .from(workoutPosts)
        .where(eq(workoutPosts.id, postId))
        .limit(1);
      if (!post) {
        return reply.code(404).send({ error: "not_found", message: "Post not found." });
      }

      const [existing] = await db
        .select({ id: postLikes.id })
        .from(postLikes)
        .where(and(eq(postLikes.postId, postId), eq(postLikes.userId, me)))
        .limit(1);

      let liked: boolean;
      if (existing) {
        await db.delete(postLikes).where(eq(postLikes.id, existing.id));
        liked = false;
      } else {
        await db.insert(postLikes).values({ postId, userId: me });
        liked = true;
      }

      const [{ cnt }] = await db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(postLikes)
        .where(eq(postLikes.postId, postId));

      return { liked, like_count: cnt };
    }
  );

  app.get(
    "/posts/:id/comments",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "List comments on a workout post",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request) => {
      const db = getDb();
      const rows = await db
        .select({
          id: postComments.id,
          content: postComments.content,
          createdAt: postComments.createdAt,
          userId: postComments.userId,
          displayName: users.displayName,
          username: users.username,
          avatarUrl: users.avatarUrl,
        })
        .from(postComments)
        .innerJoin(users, eq(postComments.userId, users.id))
        .where(eq(postComments.postId, request.params.id))
        .orderBy(postComments.createdAt);

      return {
        comments: rows.map((r) => ({
          id: r.id,
          content: r.content,
          created_at: r.createdAt.toISOString(),
          author: {
            id: r.userId,
            display_name: r.displayName,
            username: r.username,
            avatar_url: r.avatarUrl,
          },
        })),
      };
    }
  );

  app.post(
    "/posts/:id/comments",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Add a comment to a workout post",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: z.object({ content: z.string().min(1).max(600) }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const [created] = await db
        .insert(postComments)
        .values({
          postId: request.params.id,
          userId: me,
          content: request.body.content.trim(),
        })
        .returning();

      const [author] = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          username: users.username,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, me))
        .limit(1);

      return reply.code(201).send({
        comment: {
          id: created.id,
          content: created.content,
          created_at: created.createdAt.toISOString(),
          author: author
            ? {
                id: author.id,
                display_name: author.displayName,
                username: author.username,
                avatar_url: author.avatarUrl,
              }
            : { id: me, display_name: "Athlete", username: null, avatar_url: null },
        },
      });
    }
  );

  app.delete(
    "/comments/:id",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Delete one of your comments",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(postComments)
        .where(
          and(
            eq(postComments.id, request.params.id),
            eq(postComments.userId, request.auth.userId)
          )
        )
        .returning({ id: postComments.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Comment not found." });
      }
      return { ok: true, id: deleted.id };
    }
  );

  app.post(
    "/posts/:id/copy-routine",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Clone a posted workout into a new saved routine",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;

      const [post] = await db
        .select()
        .from(workoutPosts)
        .where(eq(workoutPosts.id, request.params.id))
        .limit(1);
      if (!post || !post.workoutId) {
        return reply
          .code(404)
          .send({ error: "not_found", message: "Post has no linked workout to copy." });
      }

      const [srcWorkout] = await db
        .select()
        .from(workouts)
        .where(eq(workouts.id, post.workoutId))
        .limit(1);
      if (!srcWorkout) {
        return reply.code(404).send({ error: "not_found", message: "Linked workout not found." });
      }

      const srcExercises = await db
        .select()
        .from(workoutExercises)
        .where(eq(workoutExercises.workoutId, srcWorkout.id))
        .orderBy(workoutExercises.orderIndex);

      const newRoutine = await db.transaction(async (tx) => {
        const [r] = await tx
          .insert(routines)
          .values({
            userId: me,
            name: `${srcWorkout.title} (Copy)`.slice(0, 120),
            notes: `Copied from social post: ${post.title}`,
          })
          .returning();

        for (let i = 0; i < srcExercises.length; i++) {
          const we = srcExercises[i];
          const [re] = await tx
            .insert(routineExercises)
            .values({
              routineId: r.id,
              exerciseId: we.exerciseId,
              orderIndex: i,
              supersetId: we.supersetId,
              restSeconds: we.restSeconds,
              notes: we.notes,
            })
            .returning();

          const srcSets = await tx
            .select()
            .from(workoutSets)
            .where(eq(workoutSets.workoutExerciseId, we.id))
            .orderBy(workoutSets.setIndex);

          for (let j = 0; j < srcSets.length; j++) {
            const s = srcSets[j];
            await tx.insert(routineSets).values({
              routineExerciseId: re.id,
              setIndex: j,
              setType: s.setType,
              targetWeightKg: s.weightKg,
              targetReps: s.reps,
              targetDistanceKm: s.distanceKm,
              targetDurationSeconds: s.durationSeconds,
              targetRpe: s.rpe,
            });
          }
        }
        return r;
      });

      return reply.code(201).send({ routine_id: newRoutine.id, name: newRoutine.name });
    }
  );

  app.get(
    "/friends",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "List friends, incoming/outgoing requests, and discoverable athletes",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const db = getDb();
      const me = request.auth.userId;

      const relRows = await db
        .select()
        .from(friendships)
        .where(or(eq(friendships.requesterId, me), eq(friendships.addresseeId, me)));

      const otherIds = new Set<string>();
      for (const r of relRows) {
        otherIds.add(r.requesterId === me ? r.addresseeId : r.requesterId);
      }

      const otherUsers =
        otherIds.size > 0
          ? await db
              .select({
                id: users.id,
                displayName: users.displayName,
                username: users.username,
                bio: users.bio,
                avatarUrl: users.avatarUrl,
              })
              .from(users)
              .where(inArray(users.id, Array.from(otherIds)))
          : [];
      const userMap = new Map(otherUsers.map((u) => [u.id, serializePublicUser(u)]));

      const friends = [];
      const incoming = [];
      const outgoing = [];
      const excludedDiscover = new Set<string>([me]);

      for (const r of relRows) {
        const otherId = r.requesterId === me ? r.addresseeId : r.requesterId;
        excludedDiscover.add(otherId);
        const profile = userMap.get(otherId);
        if (!profile) continue;
        if (r.status === "accepted") {
          friends.push({ friendship_id: r.id, user: profile });
        } else if (r.status === "pending" && r.addresseeId === me) {
          incoming.push({ friendship_id: r.id, user: profile });
        } else if (r.status === "pending" && r.requesterId === me) {
          outgoing.push({ friendship_id: r.id, user: profile });
        }
      }

      const allOthers = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          username: users.username,
          bio: users.bio,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(ne(users.id, me))
        .limit(30);

      const discover = allOthers
        .filter((u) => !excludedDiscover.has(u.id))
        .map(serializePublicUser);

      return {
        friends,
        incoming_requests: incoming,
        outgoing_requests: outgoing,
        discover,
      };
    }
  );

  app.get(
    "/users/search",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Search athletes by display name or username",
        security: [{ bearerAuth: [] }],
        querystring: z.object({ q: z.string().default("") }),
      },
    },
    async (request) => {
      const db = getDb();
      const me = request.auth.userId;
      const q = request.query.q.trim();
      const pattern = `%${q}%`;

      const rows = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          username: users.username,
          bio: users.bio,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(
          q
            ? and(
                ne(users.id, me),
                or(ilike(users.displayName, pattern), ilike(users.username, pattern))
              )
            : ne(users.id, me)
        )
        .limit(25);

      return { users: rows.map(serializePublicUser) };
    }
  );

  app.post(
    "/friends/request",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Send a friend request (auto-accepts if inverse pending request exists)",
        security: [{ bearerAuth: [] }],
        body: z.object({ user_id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const targetId = request.body.user_id;
      if (targetId === me) {
        return reply.code(400).send({ error: "invalid_request", message: "Cannot add yourself." });
      }

      const [existing] = await db
        .select()
        .from(friendships)
        .where(
          or(
            and(eq(friendships.requesterId, me), eq(friendships.addresseeId, targetId)),
            and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, me))
          )
        )
        .limit(1);

      if (existing) {
        if (existing.status === "accepted") {
          return { friendship_id: existing.id, status: "accepted" };
        }
        if (existing.addresseeId === me && existing.status === "pending") {
          const [accepted] = await db
            .update(friendships)
            .set({ status: "accepted", updatedAt: new Date() })
            .where(eq(friendships.id, existing.id))
            .returning();
          return { friendship_id: accepted.id, status: accepted.status };
        }
        return { friendship_id: existing.id, status: existing.status };
      }

      const [created] = await db
        .insert(friendships)
        .values({ requesterId: me, addresseeId: targetId, status: "pending" })
        .returning();

      return reply.code(201).send({ friendship_id: created.id, status: created.status });
    }
  );

  app.post(
    "/friends/:id/accept",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Accept an incoming friend request",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [updated] = await db
        .update(friendships)
        .set({ status: "accepted", updatedAt: new Date() })
        .where(
          and(
            eq(friendships.id, request.params.id),
            eq(friendships.addresseeId, request.auth.userId)
          )
        )
        .returning();
      if (!updated) {
        return reply.code(404).send({ error: "not_found", message: "Friend request not found." });
      }
      return { friendship_id: updated.id, status: updated.status };
    }
  );

  app.delete(
    "/friends/:id",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Decline, cancel, or remove a friendship",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const [deleted] = await db
        .delete(friendships)
        .where(
          and(
            eq(friendships.id, request.params.id),
            or(eq(friendships.requesterId, me), eq(friendships.addresseeId, me))
          )
        )
        .returning({ id: friendships.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Friendship not found." });
      }
      return { ok: true, id: deleted.id };
    }
  );

  app.get(
    "/profile/:userId",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Get a Hevy-style athlete profile with stats and visible workout posts",
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const targetId = request.params.userId;

      const [target] = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          username: users.username,
          bio: users.bio,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);
      if (!target) {
        return reply.code(404).send({ error: "not_found", message: "Athlete not found." });
      }

      let status: "self" | "friends" | "pending_outgoing" | "pending_incoming" | "none" =
        targetId === me ? "self" : "none";
      let friendshipId: string | null = null;

      if (targetId !== me) {
        const [rel] = await db
          .select()
          .from(friendships)
          .where(
            or(
              and(eq(friendships.requesterId, me), eq(friendships.addresseeId, targetId)),
              and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, me))
            )
          )
          .limit(1);
        if (rel) {
          friendshipId = rel.id;
          if (rel.status === "accepted") status = "friends";
          else if (rel.requesterId === me) status = "pending_outgoing";
          else status = "pending_incoming";
        }
      }

      const [{ totalWorkouts, totalVolumeKg }] = await db
        .select({
          totalWorkouts: sql<number>`count(*)::int`,
          totalVolumeKg: sql<number>`coalesce(sum(${workouts.totalVolumeKg}), 0)::float`,
        })
        .from(workouts)
        .where(and(eq(workouts.userId, targetId), eq(workouts.status, "completed")));

      const weekAgo = new Date(Date.now() - 7 * 86400_000);
      const [{ weeklyWorkouts }] = await db
        .select({ weeklyWorkouts: sql<number>`count(*)::int` })
        .from(workouts)
        .where(
          and(
            eq(workouts.userId, targetId),
            eq(workouts.status, "completed"),
            gte(workouts.startTime, weekAgo)
          )
        );

      const friendIds = await getAcceptedFriendIds(targetId);

      const visFilter =
        status === "self"
          ? eq(workoutPosts.userId, targetId)
          : status === "friends"
          ? and(
              eq(workoutPosts.userId, targetId),
              inArray(workoutPosts.visibility, ["public", "friends"])
            )
          : and(eq(workoutPosts.userId, targetId), eq(workoutPosts.visibility, "public"));

      const postRows = await db
        .select()
        .from(workoutPosts)
        .where(visFilter)
        .orderBy(desc(workoutPosts.createdAt))
        .limit(20);

      return {
        user: serializePublicUser(target),
        stats: {
          total_workouts: totalWorkouts,
          total_volume_kg: Math.round(totalVolumeKg),
          friends_count: friendIds.length,
          weekly_workouts: weeklyWorkouts,
        },
        friendship_status: status,
        friendship_id: friendshipId,
        posts: await enrichPosts(postRows, me),
      };
    }
  );
};
