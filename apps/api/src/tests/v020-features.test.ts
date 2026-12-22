import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, inArray } from "drizzle-orm";
import { todayIsoDate } from "@anvil/shared";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { serverSettings, users } from "../db/schema.js";
import { setAiTransportForTests } from "../services/ai-meal-parser.js";

let app: FastifyInstance;
let adminToken = "";
let adminId = "";
let memberToken = "";
let memberId = "";
let prevServerAiRow: typeof serverSettings.$inferSelect | null = null;
let benchExerciseId = "";
let createdWorkoutId = "";
let createdPostId = "";
let createdCommentId = "";
let friendshipId = "";

const stamp = Date.now();
const adminEmail = `v020-admin-${stamp}@anvil.local`;
const memberEmail = `v020-member-${stamp}@anvil.local`;

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();

  const db = getDb();
  const [existingAi] = await db
    .select()
    .from(serverSettings)
    .where(eq(serverSettings.key, "ai_config"))
    .limit(1);
  prevServerAiRow = existingAi ?? null;

  const regAdmin = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: {
      email: adminEmail,
      password: "StrongPassword123!",
      display_name: "Admin Lifter",
    },
  });
  expect(regAdmin.statusCode).toBe(201);
  adminToken = regAdmin.json().token;
  adminId = regAdmin.json().user.id;

  // Explicitly mark admin user as admin in case DB already had an earlier user
  await db.update(users).set({ isAdmin: true }).where(eq(users.id, adminId));

  const regMember = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: {
      email: memberEmail,
      password: "StrongPassword123!",
      display_name: "Friend Lifter",
    },
  });
  expect(regMember.statusCode).toBe(201);
  memberToken = regMember.json().token;
  memberId = regMember.json().user.id;
  // Explicitly ensure second user is non-admin
  await db.update(users).set({ isAdmin: false }).where(eq(users.id, memberId));
});

afterAll(async () => {
  setAiTransportForTests(null);
  const db = getDb();
  const ids = [adminId, memberId].filter(Boolean);
  if (ids.length > 0) {
    await db.delete(users).where(inArray(users.id, ids));
  }
  if (prevServerAiRow) {
    await db
      .insert(serverSettings)
      .values(prevServerAiRow)
      .onConflictDoUpdate({
        target: serverSettings.key,
        set: { value: prevServerAiRow.value, updatedAt: prevServerAiRow.updatedAt },
      });
  } else {
    await db.delete(serverSettings).where(eq(serverSettings.key, "ai_config"));
  }
  await app.close();
  await closeDb();
});

describe("Anvil v0.2.0 Features", () => {
  it("reports a valid semver version on /health", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("enforces admin-only server-wide AI config and inherits it safely for non-admins", async () => {
    // Non-admin blocked
    const forbidden = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/server/ai",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        provider: "openai_compatible",
        base_url: "https://api.example.com/v1",
        model: "gpt-4o-mini",
        api_key: "sk-member-nope-123456",
      },
    });
    expect(forbidden.statusCode).toBe(403);

    // Admin saves server-wide key
    const saved = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/server/ai",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        provider: "openai_compatible",
        base_url: "https://api.example.com/v1",
        model: "gpt-4o-mini",
        api_key: "sk-server-shared-987654",
      },
    });
    expect(saved.statusCode).toBe(200);
    const adminBody = saved.json();
    expect(adminBody.is_admin).toBe(true);
    expect(adminBody.server_configured).toBe(true);
    expect(adminBody.server_source).toBe("admin_db");
    expect(adminBody.server_api_key_preview).toBeTruthy();

    // Member inherits without seeing server_api_key_preview
    const memberAi = await app.inject({
      method: "GET",
      url: "/api/v1/settings/ai",
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(memberAi.statusCode).toBe(200);
    const mBody = memberAi.json();
    expect(mBody.is_admin).toBe(false);
    expect(mBody.server_configured).toBe(true);
    expect(mBody.effective_source).toBe("server_admin");
    expect(mBody.effective_provider).toBe("openai_compatible");
    expect(mBody.effective_model).toBe("gpt-4o-mini");
    expect(mBody.server_api_key_preview).toBeNull();

    // Member sets personal override then resets back to server default
    const override = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/ai",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        provider: "gemini",
        model: "gemini-2.5-flash",
        api_key: "AIza-personal-key-111111",
      },
    });
    expect(override.statusCode).toBe(200);
    expect(override.json().has_personal_override).toBe(true);
    expect(override.json().effective_source).toBe("user");

    const reset = await app.inject({
      method: "PUT",
      url: "/api/v1/settings/ai",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { provider: "gemini", use_server_default: true },
    });
    expect(reset.statusCode).toBe(200);
    expect(reset.json().has_personal_override).toBe(false);
    expect(reset.json().effective_source).toBe("server_admin");

    // Verify AI meal parser uses server key via mocked transport
    setAiTransportForTests(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                items: [
                  {
                    name: "Greek Yogurt",
                    quantity: 1,
                    serving_size: 200,
                    serving_unit: "g",
                    calories_kcal: 150,
                    protein_g: 20,
                    carbs_g: 8,
                    fat_g: 3,
                    fiber_g: 0,
                    sugar_g: 6,
                    sodium_mg: 70,
                    confidence: 0.95,
                  },
                ],
              }),
            },
          },
        ],
      }),
    }));

    const parsed = await app.inject({
      method: "POST",
      url: "/api/v1/nutrition/ai-parse",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { text: "200g greek yogurt", meal_slot: "breakfast", auto_log: false },
    });
    expect(parsed.statusCode).toBe(200);
    expect(parsed.json().provider).toBe("openai_compatible");
    expect(parsed.json().items[0].name).toBe("Greek Yogurt");
  });

  it("persists username, bio, avatar_url, dashboard_layout and rejects duplicate username", async () => {
    const u1 = `admin_${stamp}`.slice(0, 24);
    const layout = [
      { id: "hydration", visible: true, size: "half" },
      { id: "calories_macros", visible: true, size: "full" },
    ];
    const patch = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        username: u1,
        bio: "Strength & macro consistency",
        avatar_url: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
        dashboard_layout: layout,
      },
    });
    expect(patch.statusCode).toBe(200);
    const user = patch.json().user;
    expect(user.username).toBe(u1);
    expect(user.bio).toBe("Strength & macro consistency");
    expect(user.dashboard_layout).toEqual(layout);

    // Duplicate username rejected with 409
    const dup = await app.inject({
      method: "PATCH",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { username: u1 },
    });
    expect(dup.statusCode).toBe(409);
  });

  it("exposes seeded exercise image_urls", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/exercises?q=bench",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const list = res.json().exercises as Array<{ id: string; name: string; image_urls: string[] }>;
    expect(list.length).toBeGreaterThan(0);
    expect(list[0].image_urls.length).toBeGreaterThan(0);
    benchExerciseId = list[0].id;
  });

  it("syncs Health Connect daily samples and deduplicates identical weights", async () => {
    const today = todayIsoDate();
    const sync1 = await app.inject({
      method: "POST",
      url: "/api/v1/health-connect/sync",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        days: [
          {
            date: today,
            steps: 9450,
            active_calories_kcal: 620,
            total_calories_kcal: 2650,
            sleep_minutes: 455,
            resting_heart_rate_bpm: 56,
            distance_meters: 7200,
          },
        ],
        weights: [{ date: today, weight_kg: 82.4, body_fat_pct: 14.5 }],
      },
    });
    expect(sync1.statusCode).toBe(200);
    expect(sync1.json().synced_days).toBe(1);
    expect(sync1.json().synced_weights).toBe(1);

    // Re-sync same weight -> skipped as duplicate
    const sync2 = await app.inject({
      method: "POST",
      url: "/api/v1/health-connect/sync",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        days: [
          {
            date: today,
            steps: 10100,
            active_calories_kcal: 680,
            total_calories_kcal: 2710,
            sleep_minutes: 455,
            resting_heart_rate_bpm: 55,
            distance_meters: 7800,
          },
        ],
        weights: [{ date: today, weight_kg: 82.4 }],
      },
    });
    expect(sync2.statusCode).toBe(200);
    expect(sync2.json().synced_weights).toBe(0);

    const summary = await app.inject({
      method: "GET",
      url: "/api/v1/health-connect/summary?days=7",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(summary.statusCode).toBe(200);
    expect(summary.json().today.steps).toBe(10100);
    expect(summary.json().today.resting_heart_rate_bpm).toBe(55);
  });

  it("supports end-to-end social flow: friends, workout post, feed, like, comment, copy-routine, profile", async () => {
    // Member sends friend request to admin
    const reqRes = await app.inject({
      method: "POST",
      url: "/api/v1/social/friends/request",
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { user_id: adminId },
    });
    expect(reqRes.statusCode).toBe(201);
    friendshipId = reqRes.json().friendship_id;

    // Admin accepts
    const accRes = await app.inject({
      method: "POST",
      url: `/api/v1/social/friends/${friendshipId}/accept`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(accRes.statusCode).toBe(200);
    expect(accRes.json().status).toBe("accepted");

    // Admin logs a completed workout
    const now = new Date();
    const start = new Date(now.getTime() - 45 * 60_000);
    const wRes = await app.inject({
      method: "POST",
      url: "/api/v1/workouts",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        title: "Push Power Session",
        start_time: start.toISOString(),
        end_time: now.toISOString(),
        exercises: [
          {
            exercise_id: benchExerciseId,
            order_index: 0,
            sets: [
              { set_index: 0, set_type: "normal", weight_kg: 100, reps: 5, is_completed: true },
              { set_index: 1, set_type: "normal", weight_kg: 102.5, reps: 5, is_completed: true },
            ],
          },
        ],
      },
    });
    expect(wRes.statusCode).toBe(201);
    createdWorkoutId = wRes.json().workout.id;

    // Admin shares workout post to friends
    const postRes = await app.inject({
      method: "POST",
      url: "/api/v1/social/posts",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        workout_id: createdWorkoutId,
        title: "Bench feeling strong!",
        caption: "Solid top set at 102.5 kg",
        visibility: "friends",
      },
    });
    expect([200, 201]).toContain(postRes.statusCode);
    createdPostId = postRes.json().post.id;

    // Member sees it in friends feed
    const feedRes = await app.inject({
      method: "GET",
      url: "/api/v1/social/feed?scope=friends",
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(feedRes.statusCode).toBe(200);
    const found = (feedRes.json().posts as Array<{ id: string }>).find((p) => p.id === createdPostId);
    expect(found).toBeDefined();

    // Member likes post
    const likeRes = await app.inject({
      method: "POST",
      url: `/api/v1/social/posts/${createdPostId}/like`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(likeRes.statusCode).toBe(200);
    expect(likeRes.json()).toMatchObject({ liked: true, like_count: 1, my_reaction: "like" });

    // Member comments on post
    const comRes = await app.inject({
      method: "POST",
      url: `/api/v1/social/posts/${createdPostId}/comments`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { content: "Huge lift!" },
    });
    expect(comRes.statusCode).toBe(201);
    createdCommentId = comRes.json().comment.id;

    // Member copies posted workout as a routine
    const copyRes = await app.inject({
      method: "POST",
      url: `/api/v1/social/posts/${createdPostId}/copy-routine`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(copyRes.statusCode).toBe(201);
    expect(copyRes.json().routine_id).toBeTruthy();

    // Member views admin's profile
    const profRes = await app.inject({
      method: "GET",
      url: `/api/v1/social/profile/${adminId}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(profRes.statusCode).toBe(200);
    expect(profRes.json().friendship_status).toBe("following");
    expect(profRes.json().stats.total_workouts).toBeGreaterThanOrEqual(1);
    expect(profRes.json().posts.length).toBeGreaterThanOrEqual(1);

    // Cleanup comment check
    const delCom = await app.inject({
      method: "DELETE",
      url: `/api/v1/social/comments/${createdCommentId}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(delCom.statusCode).toBe(200);
  });
});
