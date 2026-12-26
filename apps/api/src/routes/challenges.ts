import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { randomBytes } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  addDaysIsoDate,
  CHALLENGE_METRIC_IDS,
  CHALLENGE_METRICS,
  challengeAccepts,
  IsoDateSchema,
  MAX_CHALLENGE_EXERCISES,
  type ChallengeMetric,
} from "@anvil/shared";
import { getDb } from "../db/client.js";
import { challengeInvites, challengeMembers, challenges, exercises, users } from "../db/schema.js";
import { mutualFriendIds, standings, type Challenge } from "../services/challenges.js";
import { localToday, userTimeZone } from "../services/local-day.js";
import { getBlockedPeerIds, isBlockedEitherWay } from "../services/moderation.js";
import { notify } from "../services/notifications.js";
import { limit } from "../services/rate-limit.js";

const MAX_MEMBERS = 500;
const SHOWN = 100;
const Visibility = z.enum(["public", "private"]);

async function membership(challengeId: string, userId: string) {
  const [row] = await getDb()
    .select({ joinedAt: challengeMembers.joinedAt })
    .from(challengeMembers)
    .where(and(eq(challengeMembers.challengeId, challengeId), eq(challengeMembers.userId, userId)))
    .limit(1);
  return row !== undefined;
}

/** An open invitation of someone the user has not blocked. */
async function openInvites(userId: string, challengeId?: string) {
  const blocked = await getBlockedPeerIds(userId);
  return getDb()
    .select({ challengeId: challengeInvites.challengeId, inviter: users.displayName })
    .from(challengeInvites)
    .innerJoin(users, eq(users.id, challengeInvites.inviterId))
    .where(
      and(
        eq(challengeInvites.userId, userId),
        isNull(challengeInvites.declinedAt),
        challengeId ? eq(challengeInvites.challengeId, challengeId) : undefined,
        blocked.length > 0 ? notInArray(challengeInvites.inviterId, blocked) : undefined
      )
    );
}

/** What everyone who may see a challenge gets, without its standings. */
async function summaries(list: Challenge[], me: string) {
  if (list.length === 0) return [];
  const db = getDb();
  const ids = list.map((c) => c.id);
  const exerciseIds = [...new Set(list.flatMap((c) => c.exerciseIds))];
  const [zone, counts, owners, names] = await Promise.all([
    userTimeZone(me),
    db
      .select({ id: challengeMembers.challengeId, n: sql<number>`count(*)::int`, mine: sql<boolean>`bool_or(${challengeMembers.userId} = ${me})` })
      .from(challengeMembers)
      .innerJoin(users, eq(users.id, challengeMembers.userId))
      .where(and(inArray(challengeMembers.challengeId, ids), isNull(users.suspendedAt)))
      .groupBy(challengeMembers.challengeId),
    db.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, list.map((c) => c.ownerId))),
    exerciseIds.length > 0
      ? db.select({ id: exercises.id, name: exercises.name }).from(exercises).where(inArray(exercises.id, exerciseIds))
      : [],
  ]);
  const today = localToday(zone);
  return list.map((c) => {
    const count = counts.find((n) => n.id === c.id);
    return {
      id: c.id,
      title: c.title,
      metric: c.metric,
      visibility: c.visibility,
      exercises: c.exerciseIds.map((id) => ({ id, name: names.find((e) => e.id === id)?.name ?? "Deleted exercise" })),
      goal: c.goal,
      start_date: c.startDate,
      end_date: c.endDate,
      owner: { id: c.ownerId, display_name: owners.find((o) => o.id === c.ownerId)?.name ?? "" },
      is_owner: c.ownerId === me,
      is_member: count?.mine ?? false,
      member_count: count?.n ?? 0,
      status: today < c.startDate ? ("upcoming" as const) : today > c.endDate ? ("finished" as const) : ("active" as const),
    };
  });
}

/** One challenge with its standings. The invite code is only for people who take part. */
async function full(c: Challenge, me: string) {
  const [[summary], board, blocked] = await Promise.all([summaries([c], me), standings(c), getBlockedPeerIds(me)]);
  const hidden = new Set(blocked);
  return {
    ...summary,
    invite_code: summary.is_member ? c.inviteCode : null,
    standings: board.filter((m, i) => !hidden.has(m.user_id) && (i < SHOWN || m.user_id === me)),
    my_rank: board.find((m) => m.user_id === me)?.rank ?? null,
  };
}

async function find(id: string): Promise<Challenge | undefined> {
  const [c] = await getDb().select().from(challenges).where(eq(challenges.id, id)).limit(1);
  return c;
}

/** Public ones are open to everyone, private ones to members and people who were invited. */
async function findVisible(id: string, me: string): Promise<Challenge | undefined> {
  const c = await find(id);
  if (!c || c.ownerId === me || (await membership(id, me))) return c;
  if (await isBlockedEitherWay(me, c.ownerId)) return undefined;
  return c.visibility === "public" || (await openInvites(me, id)).length > 0 ? c : undefined;
}

/** Null when it worked, otherwise what to tell the user. */
async function join(c: Challenge, me: string): Promise<string | null> {
  if (localToday(await userTimeZone(me)) > c.endDate) return "This challenge is already over.";
  return getDb().transaction(async (tx) => {
    // One at a time, so the limit holds
    await tx.select({ id: challenges.id }).from(challenges).where(eq(challenges.id, c.id)).for("update");
    const members = await tx.select({ id: challengeMembers.userId }).from(challengeMembers).where(eq(challengeMembers.challengeId, c.id));
    if (members.some((m) => m.id === me)) return null;
    if (members.length >= MAX_MEMBERS) return "This challenge is full.";
    await tx.insert(challengeMembers).values({ challengeId: c.id, userId: me }).onConflictDoNothing();
    await tx.delete(challengeInvites).where(and(eq(challengeInvites.challengeId, c.id), eq(challengeInvites.userId, me)));
    return null;
  });
}

export const challengeRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const session = app.authenticate([], { jwtOnly: true });
  const schema = (summary: string) => ({ tags: ["Challenges"], summary, security: [{ bearerAuth: [] }] });
  const Params = z.object({ id: z.uuid() });
  const NOT_FOUND = { error: "not_found", message: "Challenge not found." };

  app.get(
    "/",
    { preHandler: [session], schema: schema("My challenges with standings, and the ones I am invited to") },
    async (request) => {
      const me = request.auth.userId;
      const mine = await getDb()
        .select({ c: challenges })
        .from(challengeMembers)
        .innerJoin(challenges, eq(challenges.id, challengeMembers.challengeId))
        .where(eq(challengeMembers.userId, me))
        .orderBy(desc(challenges.startDate));
      const out = [];
      for (const { c } of mine) out.push(await full(c, me));

      const open = await openInvites(me);
      const invited = open.length
        ? await getDb().select().from(challenges).where(inArray(challenges.id, open.map((i) => i.challengeId)))
        : [];
      const invites = (await summaries(invited, me))
        .filter((c) => !c.is_member && c.status !== "finished")
        .map((c) => ({ ...c, invited_by: open.find((i) => i.challengeId === c.id)?.inviter ?? "" }));
      return { challenges: out, invites };
    }
  );

  app.get(
    "/discover",
    { preHandler: [session], schema: schema("Public challenges that are running or coming up, the biggest first") },
    async (request) => {
      const me = request.auth.userId;
      const blocked = await getBlockedPeerIds(me);
      const today = localToday(await userTimeZone(me));
      const size = sql<number>`(select count(*)::int from ${challengeMembers} m where m.challenge_id = ${challenges.id})`;
      const rows = await getDb()
        .select({ c: challenges })
        .from(challenges)
        .where(
          and(
            eq(challenges.visibility, "public"),
            gte(challenges.endDate, today),
            blocked.length > 0 ? notInArray(challenges.ownerId, blocked) : undefined,
            sql`not exists (select 1 from ${challengeMembers} m where m.challenge_id = ${challenges.id} and m.user_id = ${me})`
          )
        )
        .orderBy(desc(size), desc(challenges.createdAt))
        .limit(50);
      return { challenges: await summaries(rows.map((r) => r.c), me) };
    }
  );

  app.get(
    "/:id",
    { preHandler: [session], schema: { ...schema("One challenge with its standings"), params: Params } },
    async (request, reply) => {
      const c = await findVisible(request.params.id, request.auth.userId);
      return c ? full(c, request.auth.userId) : reply.code(404).send(NOT_FOUND);
    }
  );

  app.post(
    "/",
    {
      preHandler: [session, limit("challenge", 20, 60)],
      schema: {
        ...schema("Create a challenge and join it"),
        body: z.object({
          title: z.string().trim().min(2).max(60),
          metric: z.enum(CHALLENGE_METRIC_IDS),
          start_date: IsoDateSchema,
          end_date: IsoDateSchema,
          /** Private when left out: apps from before 0.55 only knew invite codes. */
          visibility: Visibility.default("private"),
          /** Only these count. Empty: everything does. */
          exercise_ids: z.array(z.uuid()).max(MAX_CHALLENGE_EXERCISES).default([]),
          /** To reach, in the unit of the scores: kg, seconds, km, percent or a number. */
          goal: z.number().positive().max(1e9).nullable().default(null),
        }),
      },
    },
    async (request, reply) => {
      const b = request.body;
      const refuse = (message: string) => reply.code(400).send({ error: "bad_request", message });
      if (b.end_date < b.start_date) return refuse("End date must be after the start date.");
      if (b.end_date > addDaysIsoDate(b.start_date, 366)) return refuse("A challenge can last at most one year.");
      const exerciseIds = [...new Set(b.exercise_ids)];
      const rule = CHALLENGE_METRICS[b.metric].exercises;
      if (rule === "none" && exerciseIds.length > 0) return refuse("This kind of challenge counts whole workouts.");
      if (rule === "required" && exerciseIds.length === 0) return refuse("Choose at least one exercise.");
      const db = getDb();
      if (exerciseIds.length > 0) {
        const found = await db
          .select({ name: exercises.name, tracking: exercises.trackingType })
          .from(exercises)
          .where(and(inArray(exercises.id, exerciseIds), isNull(exercises.userId)));
        if (found.length < exerciseIds.length) return refuse("Only exercises everyone has can count, not your own ones.");
        const wrong = found.find((e) => !challengeAccepts(b.metric as ChallengeMetric, e.tracking));
        if (wrong) return refuse(`${wrong.name} doesn't fit this kind of challenge.`);
      }
      const me = request.auth.userId;
      const created = await db.transaction(async (tx) => {
        const [c] = await tx
          .insert(challenges)
          .values({
            ownerId: me,
            title: b.title,
            metric: b.metric,
            visibility: b.visibility,
            exerciseIds,
            goal: b.goal,
            startDate: b.start_date,
            endDate: b.end_date,
            inviteCode: randomBytes(4).toString("hex").toUpperCase(),
          })
          .returning();
        await tx.insert(challengeMembers).values({ challengeId: c.id, userId: me });
        return c;
      });
      return reply.code(201).send(await full(created, me));
    }
  );

  app.patch(
    "/:id",
    { preHandler: [session], schema: { ...schema("Make your challenge public or private"), params: Params, body: z.object({ visibility: Visibility }) } },
    async (request, reply) => {
      const [c] = await getDb()
        .update(challenges)
        .set({ visibility: request.body.visibility })
        .where(and(eq(challenges.id, request.params.id), eq(challenges.ownerId, request.auth.userId)))
        .returning();
      return c ? full(c, request.auth.userId) : reply.code(404).send(NOT_FOUND);
    }
  );

  app.post(
    "/join",
    {
      preHandler: [session, limit("join", 20, 10)],
      schema: { ...schema("Join a challenge by invite code"), body: z.object({ code: z.string().trim().min(4).max(16) }) },
    },
    async (request, reply) => {
      const me = request.auth.userId;
      const [c] = await getDb().select().from(challenges).where(eq(challenges.inviteCode, request.body.code.toUpperCase())).limit(1);
      if (!c || (await isBlockedEitherWay(me, c.ownerId))) {
        return reply.code(404).send({ error: "not_found", message: "No challenge with that code." });
      }
      const problem = await join(c, me);
      return problem ? reply.code(400).send({ error: "bad_request", message: problem }) : full(c, me);
    }
  );

  app.post(
    "/:id/join",
    { preHandler: [session, limit("join-open", 60, 10)], schema: { ...schema("Join a public challenge, or one you are invited to"), params: Params } },
    async (request, reply) => {
      const me = request.auth.userId;
      const c = await findVisible(request.params.id, me);
      if (!c) return reply.code(404).send(NOT_FOUND);
      const problem = await join(c, me);
      return problem ? reply.code(400).send({ error: "bad_request", message: problem }) : full(c, me);
    }
  );

  app.get(
    "/:id/friends",
    { preHandler: [session], schema: { ...schema("Friends who could be invited: people who follow you and you follow back"), params: Params } },
    async (request, reply) => {
      const me = request.auth.userId;
      const { id } = request.params;
      if (!(await membership(id, me))) return reply.code(404).send(NOT_FOUND);
      const friends = [...(await mutualFriendIds(me))];
      if (friends.length === 0) return { friends: [] };
      const db = getDb();
      const [people, members, invited] = await Promise.all([
        db
          .select({ id: users.id, display_name: users.displayName, username: users.username, avatar_url: users.avatarUrl })
          .from(users)
          .where(inArray(users.id, friends))
          .orderBy(users.displayName),
        db.select({ id: challengeMembers.userId }).from(challengeMembers).where(eq(challengeMembers.challengeId, id)),
        db.select({ id: challengeInvites.userId }).from(challengeInvites).where(eq(challengeInvites.challengeId, id)),
      ]);
      return {
        friends: people.map((p) => ({
          ...p,
          state: members.some((m) => m.id === p.id) ? ("member" as const) : invited.some((i) => i.id === p.id) ? ("invited" as const) : null,
        })),
      };
    }
  );

  app.post(
    "/:id/invites",
    {
      preHandler: [session, limit("challenge-invite", 60, 60)],
      schema: { ...schema("Invite friends to a challenge you take part in"), params: Params, body: z.object({ user_ids: z.array(z.uuid()).min(1).max(50) }) },
    },
    async (request, reply) => {
      const me = request.auth.userId;
      const c = await find(request.params.id);
      if (!c || !(await membership(c.id, me))) return reply.code(404).send(NOT_FOUND);
      if (localToday(await userTimeZone(me)) > c.endDate) return reply.code(400).send({ error: "bad_request", message: "This challenge is already over." });
      const friends = await mutualFriendIds(me);
      const wanted = [...new Set(request.body.user_ids)];
      if (wanted.some((id) => !friends.has(id))) {
        return reply.code(403).send({ error: "not_friends", message: "You can only invite people who follow you and whom you follow back." });
      }
      let sent = 0;
      for (const userId of wanted) {
        if (await membership(c.id, userId)) continue;
        // Once only: someone who declined is not asked again
        const [fresh] = await getDb().insert(challengeInvites).values({ challengeId: c.id, userId, inviterId: me }).onConflictDoNothing().returning();
        if (!fresh) continue;
        sent++;
        await notify({ userId, actorId: me, type: "challenge_invite", challengeId: c.id }, request.log);
      }
      return { invited: sent };
    }
  );

  app.delete(
    "/:id/invite",
    { preHandler: [session], schema: { ...schema("Decline an invitation"), params: Params } },
    async (request) => {
      await getDb()
        .update(challengeInvites)
        .set({ declinedAt: new Date() })
        .where(and(eq(challengeInvites.challengeId, request.params.id), eq(challengeInvites.userId, request.auth.userId)));
      return { ok: true };
    }
  );

  app.delete(
    "/:id/leave",
    { preHandler: [session], schema: { ...schema("Leave a challenge (the owner leaving deletes it)"), params: Params } },
    async (request, reply) => {
      const me = request.auth.userId;
      const c = await find(request.params.id);
      if (!c) return reply.code(404).send(NOT_FOUND);
      if (c.ownerId === me) await getDb().delete(challenges).where(eq(challenges.id, c.id));
      else await getDb().delete(challengeMembers).where(and(eq(challengeMembers.challengeId, c.id), eq(challengeMembers.userId, me)));
      return { ok: true };
    }
  );
};
