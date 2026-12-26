import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, gte, ilike, inArray, isNotNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  challenges,
  contentReports,
  exercises,
  friendships,
  notifications,
  personalRecords,
  commentLikes,
  postComments,
  postLikes,
  postPhotos,
  routineExercises,
  routines,
  routineSets,
  trainingBreaks,
  userBlocks,
  users,
  workoutExercises,
  workoutPosts,
  workouts,
  workoutSets,
} from "../db/schema.js";
import { addDaysIsoDate, PhotoDataUrlSchema } from "@anvil/shared";
import { getDb } from "../db/client.js";
import { limit } from "../services/rate-limit.js";
import { currentBreak, serializeBreak } from "../services/breaks.js";
import { daySpan, localToday, userToday, workoutDay } from "../services/local-day.js";
import { notify } from "../services/notifications.js";
import { buildExerciseTimeline } from "../services/workout-telemetry.js";
import { computeRanks } from "../services/ranks.js";
import {
  excludeIds,
  getBlockedPeerIds,
  isBlockedEitherWay,
  severFriendship,
} from "../services/moderation.js";

/** A post whose workout was deleted has nothing left to show. */
const hasContent = or(isNotNull(workoutPosts.workoutId), isNotNull(workoutPosts.reviewYear), isNotNull(workoutPosts.breakId))!;

function serializePublicUser(u: {
  id: string;
  displayName: string;
  username: string | null;
  bio: string | null;
  avatarUrl: string | null;
  isPrivate?: boolean;
}) {
  return {
    id: u.id,
    display_name: u.displayName,
    username: u.username,
    bio: u.bio,
    avatar_url: u.avatarUrl,
    is_private: Boolean(u.isPrivate),
  };
}

/** Ids of the athletes this user follows (accepted). Directional: requester follows addressee. */
async function getAcceptedFriendIds(userId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ id: friendships.addresseeId })
    .from(friendships)
    .where(and(eq(friendships.status, "accepted"), eq(friendships.requesterId, userId)));
  return rows.map((r) => r.id);
}

/** The post, if this user may see it: their own, or shared with them by its visibility and the author's privacy. */
async function findVisiblePost(postId: string, viewerId: string) {
  const db = getDb();
  const [row] = await db
    .select({ post: workoutPosts, isPrivate: users.isPrivate })
    .from(workoutPosts)
    .innerJoin(users, eq(workoutPosts.userId, users.id))
    .where(eq(workoutPosts.id, postId))
    .limit(1);
  if (!row) return null;
  const { post, isPrivate } = row;
  if (post.userId === viewerId) return post;
  if (post.visibility === "private" || (await isBlockedEitherWay(viewerId, post.userId))) return null;
  if (post.visibility === "public" && !isPrivate) return post;
  return (await getAcceptedFriendIds(viewerId)).includes(post.userId) ? post : null;
}

/** Without those of people hidden from the viewer, and without the replies below them. */
function visibleComments<T extends { id: string; userId: string; parentId: string | null }>(rows: T[], blocked: Set<string>): T[] {
  const hidden = new Set(rows.filter((r) => blocked.has(r.userId)).map((r) => r.id));
  return rows.filter((r) => !hidden.has(r.id) && !(r.parentId && hidden.has(r.parentId)));
}

/** A comment on a post this user may see, written by someone they have not blocked. */
async function findVisibleComment(commentId: string, viewerId: string) {
  const [comment] = await getDb().select().from(postComments).where(eq(postComments.id, commentId)).limit(1);
  if (!comment) return null;
  const post = await findVisiblePost(comment.postId, viewerId);
  if (!post || (await isBlockedEitherWay(viewerId, comment.userId))) return null;
  return { comment, post };
}

async function countFollowers(userId: string): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(friendships)
    .where(and(eq(friendships.status, "accepted"), eq(friendships.addresseeId, userId)));
  return row?.n ?? 0;
}

/** Training hours per week for the last `weeks` weeks, oldest first (Monday-based weeks). */
async function getWeeklyHours(userId: string, weeks: number) {
  const db = getDb();
  const today = await userToday(userId);
  const mondayOf = (day: string) => addDaysIsoDate(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  const first = addDaysIsoDate(mondayOf(today), -(weeks - 1) * 7);
  const rows = await db
    .select({ startTime: workouts.startTime, endTime: workouts.endTime, timeZone: workouts.timeZone, seconds: workouts.durationSeconds })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), eq(workouts.status, "completed"), gte(workouts.startTime, daySpan(first, first).gte)));
  const seconds = new Map<string, number>();
  for (const r of rows) {
    const week = mondayOf(workoutDay(r));
    seconds.set(week, (seconds.get(week) ?? 0) + r.seconds);
  }
  return Array.from({ length: weeks }, (_, i) => {
    const week = addDaysIsoDate(first, i * 7);
    return { week_start: week, hours: Math.round(((seconds.get(week) ?? 0) / 3600) * 10) / 10 };
  });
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
      isPrivate: users.isPrivate,
    })
    .from(users)
    .where(inArray(users.id, authorIds));
  const authorMap = new Map(authorRows.map((a) => [a.id, serializePublicUser(a)]));

  const postIds = postRows.map((p) => p.id);
  const photoRows = await db
    .select({ postId: postPhotos.postId, n: sql<number>`count(*)::int` })
    .from(postPhotos)
    .where(inArray(postPhotos.postId, postIds))
    .groupBy(postPhotos.postId);
  const morePhotos = new Map(photoRows.map((r) => [r.postId, r.n]));

  const likeRows = await db
    .select({ postId: postLikes.postId, userId: postLikes.userId, reaction: postLikes.reaction })
    .from(postLikes)
    .where(inArray(postLikes.postId, postIds));
  const likeCounts = new Map<string, number>();
  const likedByMe = new Set<string>();
  const reactionCounts = new Map<string, Record<string, number>>();
  const myReaction = new Map<string, string>();
  for (const l of likeRows) {
    likeCounts.set(l.postId, (likeCounts.get(l.postId) ?? 0) + 1);
    const rc = reactionCounts.get(l.postId) ?? {};
    rc[l.reaction] = (rc[l.reaction] ?? 0) + 1;
    reactionCounts.set(l.postId, rc);
    if (l.userId === viewerId) {
      likedByMe.add(l.postId);
      myReaction.set(l.postId, l.reaction);
    }
  }

  const commentRows = await db
    .select({
      id: postComments.id,
      postId: postComments.postId,
      userId: postComments.userId,
      parentId: postComments.parentId,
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
  const blockedForComments = new Set(await getBlockedPeerIds(viewerId));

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
  for (const c of visibleComments(commentRows, blockedForComments)) {
    commentCounts.set(c.postId, (commentCounts.get(c.postId) ?? 0) + 1);
    // Out of place without what they answer
    if (c.parentId) continue;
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
      routine_name: string | null;
      description: string | null;
      start_time: string;
      duration_seconds: number;
      total_volume_kg: number;
      total_sets: number;
      pr_count: number;
      avg_heart_rate_bpm: number | null;
      max_heart_rate_bpm: number | null;
      min_heart_rate_bpm: number | null;
      active_calories_kcal: number | null;
      wear_device_name: string | null;
      gym: string | null;
      heart_rate_samples: Array<{ timestamp: string; bpm: number }> | null;
      exercise_timeline: Array<{
        exercise_id: string;
        exercise_name: string;
        start_offset_sec: number;
        end_offset_sec: number;
        sets_count: number;
      }>;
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

    const routineIds = Array.from(
      new Set(wRows.map((w) => w.routineId).filter((id): id is string => Boolean(id)))
    );
    const routineNameMap = new Map<string, string>();
    if (routineIds.length > 0) {
      const rRows = await db
        .select({ id: routines.id, name: routines.name })
        .from(routines)
        .where(inArray(routines.id, routineIds));
      for (const r of rRows) routineNameMap.set(r.id, r.name);
    }

    const prRows = await db
      .select({
        workoutId: personalRecords.workoutId,
        exerciseId: personalRecords.exerciseId,
        setId: personalRecords.workoutSetId,
        recordType: personalRecords.recordType,
        value: personalRecords.value,
      })
      .from(personalRecords)
      .where(inArray(personalRecords.workoutId, workoutIds));
    const prCountMap = new Map<string, number>();
    type PrMark = { record_type: (typeof prRows)[number]["recordType"]; value: number };
    // Records belong to the set that broke them; total volume belongs to the whole exercise
    const prsByOwner = new Map<string, PrMark[]>();
    const takePrs = (key: string) => {
      const marks = prsByOwner.get(key) ?? [];
      prsByOwner.delete(key);
      return marks;
    };
    for (const pr of prRows) {
      prCountMap.set(pr.workoutId, (prCountMap.get(pr.workoutId) ?? 0) + 1);
      const owner = pr.setId ?? `${pr.workoutId}:${pr.exerciseId}`;
      prsByOwner.set(owner, [...(prsByOwner.get(owner) ?? []), { record_type: pr.recordType, value: pr.value }]);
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
        notes: workoutExercises.notes,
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
        notes: string | null;
        prs: PrMark[];
        sets: Array<{
          set_type: string;
          weight_kg: number | null;
          reps: number | null;
          distance_km: number | null;
          duration_seconds: number | null;
          rpe: number | null;
          prs: PrMark[];
        }>;
      }>
    >();
    const rawTimelineExByWorkout = new Map<
      string,
      Array<{
        exercise_id: string;
        exercise_name: string;
        sets: Array<{ is_completed: boolean; completed_at: string | null }>;
      }>
    >();

    for (const we of weRows) {
      const allSets = setsByWe.get(we.id) ?? [];
      const sets = allSets.filter((s) => s.isCompleted);
      const working = sets.length > 0 ? sets : allSets;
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
        notes: we.notes ?? null,
        prs: takePrs(`${we.workoutId}:${we.exerciseId}`),
        sets: [...working]
          .sort((a, b) => a.setIndex - b.setIndex)
          .map((s) => ({
            set_type: s.setType,
            weight_kg: s.weightKg ?? null,
            reps: s.reps ?? null,
            distance_km: s.distanceKm ?? null,
            duration_seconds: s.durationSeconds ?? null,
            rpe: s.rpe ?? null,
            prs: takePrs(s.id),
          })),
      });
      exByWorkout.set(we.workoutId, list);

      const tList = rawTimelineExByWorkout.get(we.workoutId) ?? [];
      tList.push({
        exercise_id: we.exerciseId,
        exercise_name: we.name,
        sets: allSets.map((s) => ({
          is_completed: s.isCompleted,
          completed_at: s.completedAt?.toISOString() ?? null,
        })),
      });
      rawTimelineExByWorkout.set(we.workoutId, tList);
    }

    for (const w of wRows) {
      const timeline = buildExerciseTimeline(
        w.startTime,
        w.durationSeconds,
        rawTimelineExByWorkout.get(w.id) ?? []
      );
      workoutMap.set(w.id, {
        id: w.id,
        title: w.title,
        routine_name: w.routineId ? routineNameMap.get(w.routineId) ?? null : null,
        description: w.description,
        start_time: w.startTime.toISOString(),
        duration_seconds: w.durationSeconds,
        total_volume_kg: Math.round(w.totalVolumeKg),
        total_sets: w.totalSets,
        pr_count: prCountMap.get(w.id) ?? 0,
        avg_heart_rate_bpm: w.avgHeartRateBpm ?? null,
        max_heart_rate_bpm: w.maxHeartRateBpm ?? null,
        min_heart_rate_bpm: w.minHeartRateBpm ?? null,
        active_calories_kcal: w.activeCaloriesKcal ?? null,
        wear_device_name: w.wearDeviceName ?? null,
        gym: w.gymName ?? null,
        heart_rate_samples: w.heartRateSamples ?? null,
        exercise_timeline: timeline,
        exercises: exByWorkout.get(w.id) ?? [],
      });
    }
  }

  const breakIds = postRows.flatMap((p) => p.breakId ?? []);
  const breakRows =
    breakIds.length > 0 ? await db.select().from(trainingBreaks).where(inArray(trainingBreaks.id, breakIds)) : [];
  const breakMap = new Map(breakRows.map((b) => [b.id, { start_date: b.startDate, end_date: b.endDate }]));

  return postRows.map((p) => ({
    id: p.id,
    title: p.title,
    caption: p.caption,
    photo_url: p.photoUrl,
    photo_count: (p.photoUrl ? 1 : 0) + (morePhotos.get(p.id) ?? 0),
    review_year: p.reviewYear,
    break: p.breakId ? breakMap.get(p.breakId) ?? null : null,
    visibility: p.visibility,
    created_at: p.createdAt.toISOString(),
    author: authorMap.get(p.userId) ?? {
      id: p.userId,
      display_name: "Athlete",
      username: null,
      bio: null,
      avatar_url: null,
      is_private: false,
    },
    workout: p.workoutId ? workoutMap.get(p.workoutId) ?? null : null,
    like_count: likeCounts.get(p.id) ?? 0,
    liked_by_me: likedByMe.has(p.id),
    reactions: reactionCounts.get(p.id) ?? {},
    my_reaction: myReaction.get(p.id) ?? null,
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
      const blockedIds = await getBlockedPeerIds(me);
      const friendIds = (await getAcceptedFriendIds(me)).filter((id) => !blockedIds.includes(id));

      // Whole-profile privacy: non-friends cannot see posts from private profiles in Discover All
      const privateUserRows = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.isPrivate, true));
      const allowedPrivateSet = new Set([me, ...friendIds]);
      const hiddenAuthorIds = privateUserRows
        .map((u) => u.id)
        .filter((id) => !allowedPrivateSet.has(id));

      let whereCond;
      if (scope === "mine") {
        whereCond = and(eq(workoutPosts.userId, me), hasContent);
      } else if (scope === "all") {
        const publicCond =
          hiddenAuthorIds.length > 0
            ? and(
                eq(workoutPosts.visibility, "public"),
                sql`${workoutPosts.userId} NOT IN (${sql.join(
                  hiddenAuthorIds.map((id) => sql`${id}`),
                  sql`, `
                )})`
              )!
            : eq(workoutPosts.visibility, "public");
        const visibleParts = [eq(workoutPosts.userId, me), publicCond];
        if (friendIds.length > 0) {
          visibleParts.push(
            and(
              inArray(workoutPosts.userId, friendIds),
              inArray(workoutPosts.visibility, ["public", "friends"])
            )!
          );
        }
        whereCond = and(hasContent, or(...visibleParts));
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
        whereCond = and(hasContent, or(...visibleParts));
      }

      const notBlocked =
        blockedIds.length > 0
          ? sql`${workoutPosts.userId} NOT IN (${sql.join(
              blockedIds.map((id) => sql`${id}`),
              sql`, `
            )})`
          : undefined;

      const rows = await db
        .select()
        .from(workoutPosts)
        .where(notBlocked ? and(whereCond, notBlocked) : whereCond)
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
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("post", 60, 60)],
      schema: {
        tags: ["Social"],
        summary: "Create or update a workout post (workouts only)",
        security: [{ bearerAuth: [] }],
        body: z.object({
          workout_id: z.uuid(),
          title: z.string().min(1).max(200),
          caption: z.string().max(1500).nullable().optional(),
          photo_url: PhotoDataUrlSchema.max(1_200_000).nullable().optional(),
          visibility: z.enum(["friends", "public", "private"]).default("public"),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const b = request.body;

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

      const [created] = await db
        .insert(workoutPosts)
        .values({
          userId: me,
          workoutId: b.workout_id,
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

  app.post(
    "/year-posts",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("post", 60, 60)],
      bodyLimit: 7 * 1024 * 1024,
      schema: {
        tags: ["Social"],
        summary: "Post cards from your year in review to the feed",
        security: [{ bearerAuth: [] }],
        body: z.object({
          year: z.number().int().min(2000).max(2100),
          caption: z.string().max(1500).nullable().optional(),
          photos: z.array(PhotoDataUrlSchema.max(500_000)).min(1).max(12),
          visibility: z.enum(["friends", "public", "private"]).default("public"),
        }),
      },
    },
    async (request, reply) => {
      const me = request.auth.userId;
      const { year, caption, photos, visibility } = request.body;
      const created = await getDb().transaction(async (tx) => {
        const [post] = await tx
          .insert(workoutPosts)
          .values({
            userId: me,
            title: `My ${year} in Iron`,
            caption: caption?.trim() || null,
            photoUrl: photos[0],
            reviewYear: year,
            visibility,
          })
          .returning();
        if (photos.length > 1) {
          await tx.insert(postPhotos).values(photos.slice(1).map((photoUrl, i) => ({ postId: post.id, position: i + 1, photoUrl })));
        }
        return post;
      });
      const [enriched] = await enrichPosts([created], me);
      return reply.code(201).send({ post: enriched });
    }
  );

  app.get(
    "/posts/:id/photos",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Get all pictures of a post you are allowed to see",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const post = await findVisiblePost(request.params.id, request.auth.userId);
      if (!post) return reply.code(404).send({ error: "not_found", message: "Post not found." });
      const more = await getDb()
        .select({ photoUrl: postPhotos.photoUrl })
        .from(postPhotos)
        .where(eq(postPhotos.postId, post.id))
        .orderBy(postPhotos.position);
      return { photos: [...(post.photoUrl ? [post.photoUrl] : []), ...more.map((m) => m.photoUrl)] };
    }
  );

  app.get(
    "/posts/:id",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Get one workout post you are allowed to see",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const post = await findVisiblePost(request.params.id, request.auth.userId);
      if (!post) return reply.code(404).send({ error: "not_found", message: "Post not found." });
      const [enriched] = await enrichPosts([post], request.auth.userId);
      return reply.send({ post: enriched });
    }
  );

  app.patch(
    "/posts/:id",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Update visibility, title, or caption on one of your workout posts",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: z.object({
          visibility: z.enum(["public", "friends", "private"]).optional(),
          title: z.string().min(1).max(200).optional(),
          caption: z.string().max(1500).nullable().optional(),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const updates: Partial<typeof workoutPosts.$inferInsert> = {};
      if (request.body.visibility !== undefined) updates.visibility = request.body.visibility;
      if (request.body.title !== undefined) updates.title = request.body.title.trim();
      if (request.body.caption !== undefined) {
        updates.caption = request.body.caption ? request.body.caption.trim() : null;
      }

      const [updated] = await db
        .update(workoutPosts)
        .set(updates)
        .where(and(eq(workoutPosts.id, request.params.id), eq(workoutPosts.userId, me)))
        .returning();

      if (!updated) {
        return reply.code(404).send({ error: "not_found", message: "Post not found." });
      }
      const [enriched] = await enrichPosts([updated], me);
      return reply.send({ post: enriched });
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
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("like", 120, 10)],
      schema: {
        tags: ["Social"],
        summary: "Toggle a reaction (like, fire, strong, clap, trophy) on a workout post",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: z.object({ reaction: z.enum(["like", "fire", "strong", "clap", "trophy"]).optional() }).nullish(),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const postId = request.params.id;

      const post = await findVisiblePost(postId, me);
      if (!post) {
        return reply.code(404).send({ error: "not_found", message: "Post not found." });
      }

      const reaction = request.body?.reaction ?? "like";
      const [existing] = await db
        .select({ id: postLikes.id, reaction: postLikes.reaction })
        .from(postLikes)
        .where(and(eq(postLikes.postId, postId), eq(postLikes.userId, me)))
        .limit(1);

      let liked: boolean;
      if (existing && existing.reaction === reaction) {
        await db.delete(postLikes).where(eq(postLikes.id, existing.id));
        liked = false;
      } else if (existing) {
        await db.update(postLikes).set({ reaction }).where(eq(postLikes.id, existing.id));
        liked = true;
      } else {
        const [like] = await db.insert(postLikes).values({ postId, userId: me, reaction }).returning({ id: postLikes.id });
        await notify({ userId: post.userId, actorId: me, type: "like", postId, likeId: like.id }, request.log);
        liked = true;
      }

      const rows = await db
        .select({ reaction: postLikes.reaction })
        .from(postLikes)
        .where(eq(postLikes.postId, postId));
      const reactions: Record<string, number> = {};
      for (const r of rows) reactions[r.reaction] = (reactions[r.reaction] ?? 0) + 1;

      return { liked, like_count: rows.length, my_reaction: liked ? reaction : null, reactions };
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
    async (request, reply) => {
      const db = getDb();
      if (!(await findVisiblePost(request.params.id, request.auth.userId))) {
        return reply.code(404).send({ error: "not_found", message: "Post not found." });
      }
      const me = request.auth.userId;
      const all = await db
        .select({
          id: postComments.id,
          content: postComments.content,
          createdAt: postComments.createdAt,
          parentId: postComments.parentId,
          replyToId: postComments.replyToId,
          userId: postComments.userId,
          displayName: users.displayName,
          username: users.username,
          avatarUrl: users.avatarUrl,
          likes: sql<number>`(select count(*)::int from ${commentLikes} l where l.comment_id = ${postComments.id})`,
          liked: sql<boolean>`exists (select 1 from ${commentLikes} l where l.comment_id = ${postComments.id} and l.user_id = ${me})`,
        })
        .from(postComments)
        .innerJoin(users, eq(postComments.userId, users.id))
        .where(eq(postComments.postId, request.params.id))
        .orderBy(postComments.createdAt);
      const rows = visibleComments(all, new Set(await getBlockedPeerIds(me)));
      const names = new Map(rows.map((r) => [r.id, r.displayName]));

      return {
        comments: rows.map((r) => ({
          id: r.id,
          content: r.content,
          created_at: r.createdAt.toISOString(),
          parent_id: r.parentId,
          /** Who is answered, when that is another reply. */
          reply_to: r.replyToId ? names.get(r.replyToId) ?? null : null,
          like_count: r.likes,
          liked_by_me: r.liked,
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
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("comment", 30, 10)],
      schema: {
        tags: ["Social"],
        summary: "Add a comment to a workout post, or answer one",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: z.object({ content: z.string().trim().min(1).max(600), reply_to: z.uuid().optional() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const [target] = await db
        .select({ userId: workoutPosts.userId })
        .from(workoutPosts)
        .where(eq(workoutPosts.id, request.params.id))
        .limit(1);
      if (target && (await isBlockedEitherWay(me, target.userId))) {
        return reply.code(403).send({
          error: "blocked",
          message: "You can't interact with this athlete.",
        });
      }
      const post = await findVisiblePost(request.params.id, me);
      if (!post) {
        return reply.code(404).send({ error: "not_found", message: "Post not found." });
      }
      const answered = request.body.reply_to ? await findVisibleComment(request.body.reply_to, me) : null;
      if (request.body.reply_to && answered?.post.id !== post.id) {
        return reply.code(404).send({ error: "not_found", message: "The comment you answer no longer exists." });
      }
      const to = answered?.comment;
      const [created] = await db
        .insert(postComments)
        .values({
          postId: request.params.id,
          userId: me,
          content: request.body.content,
          parentId: to ? to.parentId ?? to.id : null,
          replyToId: to?.parentId ? to.id : null,
        })
        .returning();
      const about = { actorId: me, postId: post.id, commentId: created.id };
      // Whoever is answered hears about the answer, unless the post is closed to them by now
      if (to && (await findVisiblePost(post.id, to.userId))) await notify({ ...about, userId: to.userId, type: "comment_reply" }, request.log);
      if (to?.userId !== post.userId) await notify({ ...about, userId: post.userId, type: "comment" }, request.log);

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
          parent_id: created.parentId,
          reply_to: to?.parentId
            ? (await db.select({ name: users.displayName }).from(users).where(eq(users.id, to.userId)).limit(1))[0]?.name ?? null
            : null,
          like_count: 0,
          liked_by_me: false,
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

  for (const method of ["PUT", "DELETE"] as const) {
    app.route({
      method,
      url: "/comments/:id/like",
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("like", 120, 10)],
      schema: {
        tags: ["Social"],
        summary: method === "PUT" ? "Like a comment" : "Take back your like of a comment",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
      handler: async (request, reply) => {
        const db = getDb();
        const me = request.auth.userId;
        const commentId = request.params.id;
        const found = await findVisibleComment(commentId, me);
        if (!found) return reply.code(404).send({ error: "not_found", message: "Comment not found." });
        if (method === "PUT") {
          const [like] = await db.insert(commentLikes).values({ commentId, userId: me }).onConflictDoNothing().returning({ id: commentLikes.id });
          if (like) {
            await notify(
              { userId: found.comment.userId, actorId: me, type: "comment_like", postId: found.post.id, commentId, commentLikeId: like.id },
              request.log
            );
          }
        } else {
          await db.delete(commentLikes).where(and(eq(commentLikes.commentId, commentId), eq(commentLikes.userId, me)));
        }
        const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(commentLikes).where(eq(commentLikes.commentId, commentId));
        return { liked_by_me: method === "PUT", like_count: row.n };
      },
    });
  }

  app.delete(
    "/comments/:id",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Delete one of your comments, with its replies",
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
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("copy", 60, 60)],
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

      const post = await findVisiblePost(request.params.id, me);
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
        summary: "Following, followers, follow requests, and discoverable athletes",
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

      const following: Array<{ friendship_id: string; user: ReturnType<typeof serializePublicUser> }> = [];
      const followers: Array<{ friendship_id: string; user: ReturnType<typeof serializePublicUser>; i_follow_back: boolean }> = [];
      const incoming = [];
      const outgoing = [];
      const excludedDiscover = new Set<string>([me]);
      const iFollow = new Set(
        relRows.filter((r) => r.requesterId === me && r.status === "accepted").map((r) => r.addresseeId)
      );

      for (const r of relRows) {
        const otherId = r.requesterId === me ? r.addresseeId : r.requesterId;
        const profile = userMap.get(otherId);
        if (!profile) continue;
        if (r.requesterId === me) {
          excludedDiscover.add(otherId);
          if (r.status === "accepted") following.push({ friendship_id: r.id, user: profile });
          else if (r.status === "pending") outgoing.push({ friendship_id: r.id, user: profile });
        } else if (r.status === "accepted") {
          followers.push({ friendship_id: r.id, user: profile, i_follow_back: iFollow.has(otherId) });
        } else if (r.status === "pending") {
          incoming.push({ friendship_id: r.id, user: profile });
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

      const blockedIds = await getBlockedPeerIds(me);
      const discover = excludeIds(allOthers, blockedIds)
        .filter((u) => !excludedDiscover.has(u.id))
        .map(serializePublicUser);

      return {
        friends: following,
        following,
        followers,
        incoming_requests: incoming,
        outgoing_requests: outgoing,
        discover,
      };
    }
  );

  app.get(
    "/users/search",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("people", 60, 1)],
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

      const blockedIds = await getBlockedPeerIds(me);
      return { users: excludeIds(rows, blockedIds).map(serializePublicUser) };
    }
  );

  app.post(
    "/friends/request",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("follow", 100, 60)],
      schema: {
        tags: ["Social"],
        summary: "Follow an athlete (instant for public profiles, needs approval for private ones)",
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
      if (await isBlockedEitherWay(me, targetId)) {
        return reply
          .code(403)
          .send({ error: "blocked", message: "You can't send a request to this athlete." });
      }

      const [existing] = await db
        .select()
        .from(friendships)
        .where(and(eq(friendships.requesterId, me), eq(friendships.addresseeId, targetId)))
        .limit(1);
      if (existing) {
        return { friendship_id: existing.id, status: existing.status };
      }

      const [target] = await db
        .select({ isPrivate: users.isPrivate })
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);
      if (!target) {
        return reply.code(404).send({ error: "not_found", message: "Athlete not found." });
      }

      const [created] = await db
        .insert(friendships)
        .values({
          requesterId: me,
          addresseeId: targetId,
          status: target.isPrivate ? "pending" : "accepted",
        })
        .returning();

      await notify(
        {
          userId: targetId,
          actorId: me,
          type: created.status === "pending" ? "follow_request" : "follow",
          friendshipId: created.id,
        },
        request.log
      );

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
      const mineToAnswer = and(
        eq(friendships.id, request.params.id),
        eq(friendships.addresseeId, request.auth.userId)
      );
      const [updated] = await db
        .update(friendships)
        .set({ status: "accepted", updatedAt: new Date() })
        .where(and(mineToAnswer, eq(friendships.status, "pending")))
        .returning();
      if (!updated) {
        const [existing] = await db.select().from(friendships).where(mineToAnswer).limit(1);
        if (existing) return { friendship_id: existing.id, status: existing.status };
        return reply.code(404).send({ error: "not_found", message: "Friend request not found." });
      }
      // The request is dealt with: for the owner it is now simply a new follower
      await db
        .update(notifications)
        .set({ type: "follow", readAt: new Date() })
        .where(and(eq(notifications.friendshipId, updated.id), eq(notifications.type, "follow_request")));
      await notify(
        {
          userId: updated.requesterId,
          actorId: request.auth.userId,
          type: "follow_accepted",
          friendshipId: updated.id,
        },
        request.log
      );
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
    "/compare/:userId",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Compare your stats and big-lift 1RMs with another athlete you can see",
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const otherId = request.params.userId;
      if (otherId === me) {
        return reply.code(400).send({ error: "invalid_request", message: "Pick another athlete to compare with." });
      }
      const [other] = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          username: users.username,
          bio: users.bio,
          avatarUrl: users.avatarUrl,
          isPrivate: users.isPrivate,
        })
        .from(users)
        .where(eq(users.id, otherId))
        .limit(1);
      if (!other || (await isBlockedEitherWay(me, otherId))) {
        return reply.code(404).send({ error: "not_found", message: "Athlete not found." });
      }
      if (other.isPrivate) {
        const [rel] = await db
          .select({ id: friendships.id })
          .from(friendships)
          .where(
            and(
              eq(friendships.requesterId, me),
              eq(friendships.addresseeId, otherId),
              eq(friendships.status, "accepted")
            )
          )
          .limit(1);
        if (!rel) {
          return reply.code(403).send({ error: "private", message: "This profile is private." });
        }
      }
      const [meRow] = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          username: users.username,
          bio: users.bio,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, me))
        .limit(1);

      // Body weight is nobody else's business unless both follow each other
      const mutual =
        (await getAcceptedFriendIds(me)).includes(otherId) && (await getAcceptedFriendIds(otherId)).includes(me);

      const summarize = async (uid: string, showBody: boolean) => {
        const [agg] = await db
          .select({
            workouts: sql<number>`count(*)::int`,
            volume: sql<number>`coalesce(sum(${workouts.totalVolumeKg}), 0)::float`,
            seconds: sql<number>`coalesce(sum(${workouts.durationSeconds}), 0)::float`,
            sets: sql<number>`coalesce(sum(${workouts.totalSets}), 0)::int`,
          })
          .from(workouts)
          .where(and(eq(workouts.userId, uid), eq(workouts.status, "completed")));
        const [wk] = await db
          .select({ n: sql<number>`count(*)::int` })
          .from(workouts)
          .where(
            and(
              eq(workouts.userId, uid),
              eq(workouts.status, "completed"),
              gte(workouts.startTime, new Date(Date.now() - 30 * 86400_000))
            )
          );
        const ranks = await computeRanks(db, uid);
        return {
          workouts: agg.workouts,
          volume_kg: Math.round(agg.volume),
          hours: Math.round((agg.seconds / 3600) * 10) / 10,
          sets: agg.sets,
          workouts_last_30d: wk.n,
          bodyweight_kg: showBody ? ranks.bodyweight_kg : null,
          lifts: ranks.lifts.map((l) => ({
            lift: l.lift,
            best_1rm_kg: l.best_1rm_kg === null ? null : Math.round(l.best_1rm_kg * 10) / 10,
            ratio: showBody ? l.rank?.ratio ?? null : null,
            tier: l.rank?.tier ?? null,
          })),
        };
      };

      return {
        me: { user: serializePublicUser(meRow), ...(await summarize(me, true)) },
        them: { user: serializePublicUser(other), ...(await summarize(otherId, mutual)) },
      };
    }
  );

  app.get(
    "/profile/:userId",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Get an athlete profile with stats and visible workout posts",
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
          isPrivate: users.isPrivate,
        })
        .from(users)
        .where(eq(users.id, targetId))
        .limit(1);
      if (!target || (targetId !== me && (await isBlockedEitherWay(me, targetId)))) {
        return reply.code(404).send({ error: "not_found", message: "Athlete not found." });
      }

      let status: "self" | "following" | "pending_outgoing" | "none" = targetId === me ? "self" : "none";
      let friendshipId: string | null = null;
      let incomingRequestId: string | null = null;
      let followsYou = false;

      if (targetId !== me) {
        const rels = await db
          .select()
          .from(friendships)
          .where(
            or(
              and(eq(friendships.requesterId, me), eq(friendships.addresseeId, targetId)),
              and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, me))
            )
          );
        for (const rel of rels) {
          if (rel.requesterId === me) {
            friendshipId = rel.id;
            status = rel.status === "accepted" ? "following" : "pending_outgoing";
          } else if (rel.status === "accepted") {
            followsYou = true;
          } else {
            incomingRequestId = rel.id;
          }
        }
      }

      const profileLocked = Boolean(target.isPrivate) && status !== "self" && status !== "following";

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

      const followingCount = (await getAcceptedFriendIds(targetId)).length;
      const followersCount = await countFollowers(targetId);

      const posts = profileLocked
        ? []
        : await (async () => {
            const visFilter =
              status === "self"
                ? and(eq(workoutPosts.userId, targetId), hasContent)
                : status === "following"
                ? and(
                    eq(workoutPosts.userId, targetId),
                    hasContent,
                    inArray(workoutPosts.visibility, ["public", "friends"])
                  )
                : and(
                    eq(workoutPosts.userId, targetId),
                    hasContent,
                    eq(workoutPosts.visibility, "public")
                  );

            const postRows = await db
              .select()
              .from(workoutPosts)
              .where(visFilter)
              .orderBy(desc(workoutPosts.createdAt))
              .limit(20);
            return enrichPosts(postRows, me);
          })();

      const today = await userToday(request.auth.userId);
      const timeOff = profileLocked ? null : await currentBreak(targetId, today);

      let badges: Array<{ lift: string; tier: string }> = [];
      let lifts: Array<{ lift: string; best_1rm_kg: number | null; tier: string | null }> = [];
      let weeklyHours: Array<{ week_start: string; hours: number }> = [];
      if (!profileLocked) {
        weeklyHours = await getWeeklyHours(targetId, 12);
        const ranks = await computeRanks(db, targetId);
        lifts = ranks.lifts.map((l) => ({ lift: l.lift, best_1rm_kg: l.best_1rm_kg, tier: l.rank?.tier ?? null }));
        badges = ranks.selected.flatMap((lift) => {
          const r = ranks.lifts.find((l) => l.lift === lift)?.rank;
          return r?.tier ? [{ lift, tier: r.tier }] : [];
        });
      }

      return {
        user: serializePublicUser(target),
        badges,
        profile_locked: profileLocked,
        break: timeOff && serializeBreak(timeOff, today),
        stats: {
          total_workouts: profileLocked ? 0 : totalWorkouts,
          total_volume_kg: profileLocked ? 0 : Math.round(totalVolumeKg),
          friends_count: followingCount,
          followers_count: followersCount,
          following_count: followingCount,
          weekly_workouts: profileLocked ? 0 : weeklyWorkouts,
          weekly_hours: weeklyHours,
        },
        lifts,
        friendship_status: status,
        friendship_id: friendshipId,
        follows_you: followsYou,
        incoming_request_id: incomingRequestId,
        posts,
      };
    }
  );

  const BreakQuery = z.object({ tz: z.string().max(64).default("UTC") });
  const IsoDate = z.iso.date();

  app.get(
    "/break",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Get the break you are on or have planned",
        security: [{ bearerAuth: [] }],
        querystring: BreakQuery,
      },
    },
    async (request) => {
      const today = localToday(request.query.tz);
      const row = await currentBreak(request.auth.userId, today);
      if (!row) return { break: null, posted: false };
      const [post] = await getDb().select({ id: workoutPosts.id }).from(workoutPosts).where(eq(workoutPosts.breakId, row.id)).limit(1);
      return { break: serializeBreak(row, today), posted: Boolean(post) };
    }
  );

  app.put(
    "/break",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("break", 30, 60)],
      schema: {
        tags: ["Social"],
        summary: "Take a break from training, or change the current one",
        security: [{ bearerAuth: [] }],
        querystring: BreakQuery,
        body: z.object({
          start_date: IsoDate,
          end_date: IsoDate.nullable().default(null),
          reason: z.string().max(200).nullable().optional(),
          post: z.boolean().default(false),
        }),
      },
    },
    async (request, reply) => {
      const me = request.auth.userId;
      const { start_date: startDate, end_date: endDate, post } = request.body;
      const today = localToday(request.query.tz);
      const refuse = (message: string) => reply.code(400).send({ error: "invalid_dates", message });
      if (endDate && endDate < startDate) return refuse("The break has to end after it starts.");
      if (endDate && endDate < today) return refuse("The last day can't be in the past.");
      if (startDate < addDaysIsoDate(today, -365) || startDate > addDaysIsoDate(today, 365)) {
        return refuse("Pick a first day within a year from today.");
      }
      const values = { startDate, endDate, reason: request.body.reason?.trim() || null };

      const saved = await getDb().transaction(async (tx) => {
        // Two taps at once must not make two breaks
        const [user] = await tx.select({ isPrivate: users.isPrivate }).from(users).where(eq(users.id, me)).for("update");
        const existing = await currentBreak(me, today, tx);
        const [row] = existing
          ? await tx.update(trainingBreaks).set(values).where(eq(trainingBreaks.id, existing.id)).returning()
          : await tx.insert(trainingBreaks).values({ ...values, userId: me }).returning();
        const ofBreak = eq(workoutPosts.breakId, row.id);
        if (!post) {
          await tx.delete(workoutPosts).where(ofBreak);
          return row;
        }
        const updated = await tx.update(workoutPosts).set({ caption: row.reason }).where(ofBreak).returning({ id: workoutPosts.id });
        if (updated.length === 0) {
          await tx.insert(workoutPosts).values({
            userId: me,
            breakId: row.id,
            title: "Taking a break",
            caption: row.reason,
            visibility: user?.isPrivate ? "friends" : "public",
          });
        }
        return row;
      });
      return { break: serializeBreak(saved, today), posted: post };
    }
  );

  app.delete(
    "/break",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "End your break: yesterday was its last day. One that has not lasted a day is removed",
        security: [{ bearerAuth: [] }],
        querystring: BreakQuery,
      },
    },
    async (request) => {
      const today = localToday(request.query.tz);
      const row = await currentBreak(request.auth.userId, today);
      if (row) {
        const mine = eq(trainingBreaks.id, row.id);
        if (row.startDate >= today) await getDb().delete(trainingBreaks).where(mine);
        else await getDb().update(trainingBreaks).set({ endDate: addDaysIsoDate(today, -1) }).where(mine);
      }
      return { ok: true };
    }
  );

  // ── Moderation: block + report (Google Play UGC policy) ──────────────
  app.get(
    "/blocks",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: { tags: ["Social"], summary: "List users I have blocked", security: [{ bearerAuth: [] }] },
    },
    async (request) => {
      const db = getDb();
      const rows = await db
        .select({
          id: users.id,
          displayName: users.displayName,
          username: users.username,
          bio: users.bio,
          avatarUrl: users.avatarUrl,
        })
        .from(userBlocks)
        .innerJoin(users, eq(users.id, userBlocks.blockedId))
        .where(eq(userBlocks.blockerId, request.auth.userId));
      return { users: rows.map(serializePublicUser) };
    }
  );

  app.post(
    "/blocks/:userId",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Block a user (removes any friendship)",
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const targetId = request.params.userId;
      if (targetId === me) {
        return reply.code(400).send({ error: "invalid_request", message: "You can't block yourself." });
      }
      const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, targetId)).limit(1);
      if (!target) {
        return reply.code(404).send({ error: "not_found", message: "Athlete not found." });
      }
      await db.insert(userBlocks).values({ blockerId: me, blockedId: targetId }).onConflictDoNothing();
      await severFriendship(me, targetId);
      return { blocked: true };
    }
  );

  app.delete(
    "/blocks/:userId",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "Unblock a user",
        security: [{ bearerAuth: [] }],
        params: z.object({ userId: z.uuid() }),
      },
    },
    async (request) => {
      await getDb()
        .delete(userBlocks)
        .where(
          and(
            eq(userBlocks.blockerId, request.auth.userId),
            eq(userBlocks.blockedId, request.params.userId)
          )
        );
      return { blocked: false };
    }
  );

  app.post(
    "/reports",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("report", 20, 60)],
      schema: {
        tags: ["Social"],
        summary: "Report a user, post, comment or challenge for review",
        security: [{ bearerAuth: [] }],
        body: z.object({
          target_type: z.enum(["user", "post", "comment", "challenge"]),
          target_id: z.uuid(),
          reason: z.enum(["spam", "harassment", "inappropriate", "impersonation", "other"]),
          details: z.string().trim().max(1000).optional(),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const { target_type, target_id, reason, details } = request.body;

      let targetUserId: string | null = null;
      if (target_type === "user") {
        const [u] = await db.select({ id: users.id }).from(users).where(eq(users.id, target_id)).limit(1);
        targetUserId = u?.id ?? null;
      } else if (target_type === "post") {
        const [r] = await db
          .select({ userId: workoutPosts.userId })
          .from(workoutPosts)
          .where(eq(workoutPosts.id, target_id))
          .limit(1);
        targetUserId = r?.userId ?? null;
      } else if (target_type === "challenge") {
        const [r] = await db.select({ userId: challenges.ownerId }).from(challenges).where(eq(challenges.id, target_id)).limit(1);
        targetUserId = r?.userId ?? null;
      } else {
        const [r] = await db
          .select({ userId: postComments.userId })
          .from(postComments)
          .where(eq(postComments.id, target_id))
          .limit(1);
        targetUserId = r?.userId ?? null;
      }
      if (!targetUserId) {
        return reply.code(404).send({ error: "not_found", message: "Nothing to report here." });
      }
      if (targetUserId === me) {
        return reply.code(400).send({ error: "invalid_request", message: "You can't report yourself." });
      }

      const [created] = await db
        .insert(contentReports)
        .values({
          reporterId: me,
          targetType: target_type,
          targetId: target_id,
          targetUserId,
          reason,
          details: details || null,
        })
        .returning({ id: contentReports.id });
      return reply.code(201).send({ id: created.id, status: "open" });
    }
  );

  app.get(
    "/reports",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Social"],
        summary: "List open content reports (admin only)",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [me] = await db
        .select({ isAdmin: users.isAdmin })
        .from(users)
        .where(eq(users.id, request.auth.userId))
        .limit(1);
      if (!me?.isAdmin) {
        return reply.code(403).send({ error: "forbidden", message: "Admins only." });
      }
      const rows = await db
        .select()
        .from(contentReports)
        .where(eq(contentReports.status, "open"))
        .orderBy(desc(contentReports.createdAt))
        .limit(200);
      return { reports: rows };
    }
  );
};
