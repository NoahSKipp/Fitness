import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { randomBytes } from "node:crypto";
import { and, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { challengeMembers, challenges, users, workouts } from "../db/schema.js";
import { daySpan, localToday, userTimeZone, workoutDay } from "../services/local-day.js";
import { limit } from "../services/rate-limit.js";
import { getDb } from "../db/client.js";

const METRICS = ["workouts", "volume", "sets", "active_days"] as const;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

async function standings(challenge: typeof challenges.$inferSelect) {
  const db = getDb();
  const members = await db
    .select({ userId: challengeMembers.userId, displayName: users.displayName, username: users.username, avatarUrl: users.avatarUrl })
    .from(challengeMembers)
    .innerJoin(users, eq(users.id, challengeMembers.userId))
    .where(and(eq(challengeMembers.challengeId, challenge.id), isNull(users.suspendedAt)));
  const ids = members.map((m) => m.userId);
  const span = daySpan(challenge.startDate, challenge.endDate);
  const rows = ids.length
    ? await db
        .select({
          userId: workouts.userId,
          volume: workouts.totalVolumeKg,
          sets: workouts.totalSets,
          startTime: workouts.startTime,
          endTime: workouts.endTime,
          timeZone: workouts.timeZone,
        })
        .from(workouts)
        .where(and(inArray(workouts.userId, ids), eq(workouts.status, "completed"), gte(workouts.startTime, span.gte), lt(workouts.startTime, span.lt)))
    : [];
  const byUser = new Map<string, { workouts: number; volume: number; sets: number; days: Set<string> }>();
  for (const r of rows) {
    const day = workoutDay(r);
    if (day < challenge.startDate || day > challenge.endDate) continue;
    const e = byUser.get(r.userId) ?? { workouts: 0, volume: 0, sets: 0, days: new Set<string>() };
    e.workouts += 1;
    e.volume += r.volume;
    e.sets += r.sets;
    e.days.add(day);
    byUser.set(r.userId, e);
  }
  const score = (e?: { workouts: number; volume: number; sets: number; days: Set<string> }) => {
    if (!e) return 0;
    if (challenge.metric === "workouts") return e.workouts;
    if (challenge.metric === "volume") return Math.round(e.volume);
    if (challenge.metric === "sets") return e.sets;
    return e.days.size;
  };
  return members
    .map((m) => ({
      user_id: m.userId,
      display_name: m.displayName,
      username: m.username,
      avatar_url: m.avatarUrl,
      score: score(byUser.get(m.userId)),
    }))
    .sort((a, b) => b.score - a.score)
    .map((m, i) => ({ ...m, rank: i + 1 }));
}

function serialize(c: typeof challenges.$inferSelect, me: string, board: Awaited<ReturnType<typeof standings>>, zone: string) {
  const today = localToday(zone);
  return {
    id: c.id,
    title: c.title,
    metric: c.metric,
    start_date: c.startDate,
    end_date: c.endDate,
    invite_code: c.inviteCode,
    is_owner: c.ownerId === me,
    status: today < c.startDate ? "upcoming" : today > c.endDate ? "finished" : "active",
    standings: board,
    my_rank: board.find((b) => b.user_id === me)?.rank ?? null,
  };
}

export const challengeRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    { preHandler: [app.authenticate([], { jwtOnly: true })], schema: { tags: ["Challenges"], summary: "My challenges with standings", security: [{ bearerAuth: [] }] } },
    async (request) => {
      const db = getDb();
      const me = request.auth.userId;
      const mine = await db
        .select({ c: challenges })
        .from(challengeMembers)
        .innerJoin(challenges, eq(challenges.id, challengeMembers.challengeId))
        .where(eq(challengeMembers.userId, me));
      const zone = await userTimeZone(me);
      const out = [];
      for (const { c } of mine) out.push(serialize(c, me, await standings(c), zone));
      out.sort((a, b) => b.start_date.localeCompare(a.start_date));
      return { challenges: out };
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("challenge", 20, 60)],
      schema: {
        tags: ["Challenges"],
        summary: "Create a challenge and join it",
        security: [{ bearerAuth: [] }],
        body: z.object({ title: z.string().trim().min(2).max(60), metric: z.enum(METRICS), start_date: DATE, end_date: DATE }),
      },
    },
    async (request, reply) => {
      const b = request.body;
      if (b.end_date < b.start_date) return reply.code(400).send({ error: "bad_request", message: "End date must be after the start date." });
      const span = (Date.parse(b.end_date) - Date.parse(b.start_date)) / 86400000;
      if (span > 366) return reply.code(400).send({ error: "bad_request", message: "A challenge can last at most one year." });
      const db = getDb();
      const me = request.auth.userId;
      const [c] = await db
        .insert(challenges)
        .values({ ownerId: me, title: b.title, metric: b.metric, startDate: b.start_date, endDate: b.end_date, inviteCode: randomBytes(4).toString("hex").toUpperCase() })
        .returning();
      await db.insert(challengeMembers).values({ challengeId: c.id, userId: me });
      return reply.code(201).send(serialize(c, me, await standings(c), await userTimeZone(me)));
    }
  );

  app.post(
    "/join",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("join", 20, 10)],
      schema: { tags: ["Challenges"], summary: "Join a challenge by invite code", security: [{ bearerAuth: [] }], body: z.object({ code: z.string().trim().min(4).max(16) }) },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const [c] = await db.select().from(challenges).where(eq(challenges.inviteCode, request.body.code.toUpperCase())).limit(1);
      if (!c) return reply.code(404).send({ error: "not_found", message: "No challenge with that code." });
      await db.insert(challengeMembers).values({ challengeId: c.id, userId: me }).onConflictDoNothing();
      return serialize(c, me, await standings(c), await userTimeZone(me));
    }
  );

  app.delete(
    "/:id/leave",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: { tags: ["Challenges"], summary: "Leave a challenge (the owner leaving deletes it)", security: [{ bearerAuth: [] }], params: z.object({ id: z.uuid() }) },
    },
    async (request, reply) => {
      const db = getDb();
      const me = request.auth.userId;
      const [c] = await db.select().from(challenges).where(eq(challenges.id, request.params.id)).limit(1);
      if (!c) return reply.code(404).send({ error: "not_found", message: "Challenge not found." });
      if (c.ownerId === me) await db.delete(challenges).where(eq(challenges.id, c.id));
      else await db.delete(challengeMembers).where(and(eq(challengeMembers.challengeId, c.id), eq(challengeMembers.userId, me)));
      return { ok: true };
    }
  );
};
