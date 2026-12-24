import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, like } from "drizzle-orm";
import { buildApp } from "../app.js";
import { getConfig, resetConfigForTests } from "../config.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, foods, userAiSettings, users } from "../db/schema.js";
import { resolveUserAiConfig } from "../services/ai-meal-parser.js";
import { newAccountIsAdmin } from "../services/admin-rights.js";
import { provisionOrLinkAuthentikUser } from "../services/authentik.js";
import { resetRateLimitsForTests } from "../services/rate-limit.js";
import { hostedProblems } from "../services/startup-checks.js";

const tag = `sec-${Date.now()}`;
const mail = (n: string) => `${tag}-${n}@anvil.local`;
const password = "StrongPassword123!";
const savedEnv = { ...process.env };
let app: FastifyInstance;
type Person = { id: string; token: string; auth: Record<string, string> };
let owner: Person;
let stranger: Person;

const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, who?: Person, payload?: object, headers = {}) =>
  app.inject({ method, url: `/api/v1${url}`, headers: { ...who?.auth, ...headers }, ...(payload ? { payload } : {}) });
async function person(name: string): Promise<Person> {
  const r = (await call("POST", "/auth/register", undefined, { email: mail(name), password, display_name: name })).json();
  return { id: r.user.id, token: r.token, auth: { Authorization: `Bearer ${r.token}` } };
}
const env = (values: Record<string, string>) => {
  Object.assign(process.env, values);
  resetConfigForTests();
};

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  app = await buildApp({ logger: false });
  await app.ready();
  owner = await person("owner");
  stranger = await person("stranger");
  await getDb().update(users).set({ isAdmin: false }).where(like(users.email, `${tag}%`));
});
afterAll(async () => {
  process.env = savedEnv;
  resetConfigForTests();
  const mine = await getDb().select({ id: users.id }).from(users).where(like(users.email, `${tag}%`));
  for (const u of mine) await getDb().delete(users).where(eq(users.id, u.id));
  await app.close();
  await closeDb();
});

describe("other people's data", () => {
  it("keeps comments and exercises of a private post private", async () => {
    const [ex] = await getDb().select().from(exercises).limit(1);
    const w = await call("POST", "/workouts", owner, {
      title: "Secret session",
      visibility: "private",
      exercises: [{ exercise_id: ex.id, sets: [{ weight_kg: 50, reps: 5 }] }],
    });
    const post = w.json().post_id;
    await call("POST", `/social/posts/${post}/comments`, owner, { content: "my private thought" });
    expect((await call("GET", `/social/posts/${post}/comments`, owner)).json().comments).toHaveLength(1);
    expect((await call("GET", `/social/posts/${post}/comments`, stranger)).statusCode).toBe(404);
    expect((await call("POST", `/social/posts/${post}/copy-routine`, stranger)).statusCode).toBe(404);
    expect((await call("POST", `/social/posts/${post}/copy-routine`, owner)).statusCode).toBe(201);
  });

  it("does not let foods, routines or folders of others be used", async () => {
    const food = (await call("POST", "/foods", owner, { name: "Secret shake" })).json().food;
    const recipe = await call("POST", "/recipes", stranger, { name: "x", ingredients: [{ food_id: food.id }] });
    expect(recipe.statusCode).toBe(400);
    expect(recipe.body).not.toContain("Secret shake");

    const routine = (await call("POST", "/routines", owner, { name: "Secret plan", exercises: [] })).json().routine;
    const [ex] = await getDb().select().from(exercises).limit(1);
    const w = await call("POST", "/workouts", stranger, {
      title: "x",
      routine_id: routine.id,
      exercises: [{ exercise_id: ex.id, sets: [] }],
    });
    expect(w.statusCode).toBe(404);

    const folder = (await call("POST", "/routine-folders", owner, { name: "Mine" })).json().folder;
    expect((await call("POST", "/routines", stranger, { name: "x", folder_id: folder.id, exercises: [] })).statusCode).toBe(404);
    expect((await call("POST", "/routines", owner, { name: "x", folder_id: folder.id, exercises: [] })).statusCode).toBe(201);
  });

  it("keeps favorites among shared foods per person", async () => {
    const [shared] = await getDb()
      .insert(foods)
      .values({ name: `${tag} shared`, source: "community", createdBy: owner.id })
      .returning();
    const fav = async (p: Person) =>
      (await call("GET", `/foods/search?remote=false&q=${tag}`, p)).json().foods.find((f: { id: string }) => f.id === shared.id).is_favorite;
    expect((await call("PUT", `/foods/${shared.id}`, owner, { is_favorite: true })).json().food.is_favorite).toBe(true);
    expect(await fav(owner)).toBe(true);
    expect(await fav(stranger)).toBe(false);
    await getDb().delete(foods).where(eq(foods.id, shared.id));
  });

  it("shows body weight only when both follow each other", async () => {
    await call("POST", "/metrics/body", owner, { recorded_date: "2026-01-01", weight_kg: 80 });
    await call("POST", "/social/friends/request", stranger, { user_id: owner.id });
    const seen = async () => (await call("GET", `/social/compare/${owner.id}`, stranger)).json().them.bodyweight_kg;
    expect(await seen()).toBeNull();
    await call("POST", "/social/friends/request", owner, { user_id: stranger.id });
    expect(await seen()).toBe(80);
  });
});

describe("the server's own network", () => {
  it("cannot be reached through a personal AI address", async () => {
    for (const base_url of ["http://169.254.169.254/latest", "http://postgres:5432", "https://api.openai.com.evil.test/v1", "https://api.openai.com@10.0.0.1/", "https://api.openai.com:8443/v1"]) {
      expect((await call("PUT", "/settings/ai", stranger, { provider: "ollama", base_url })).statusCode).toBe(403);
    }
    expect(
      (await call("PUT", "/settings/ai", stranger, { provider: "openai_compatible", base_url: "https://openrouter.ai/api/v1", api_key: "k-123456789" })).statusCode
    ).toBe(200);
    // Addresses saved before this rule are not used either
    await getDb().update(userAiSettings).set({ provider: "ollama", baseUrl: "http://10.0.0.5:11434" }).where(eq(userAiSettings.userId, stranger.id));
    expect((await resolveUserAiConfig(getDb(), stranger.id)).source).not.toBe("user");
  });
  it("is not reached by leaving the address empty either", async () => {
    // Otherwise a made-up key would use the server's own Ollama with any model and without the daily limit
    expect((await call("PUT", "/settings/ai", stranger, { provider: "ollama", api_key: "made-up-123" })).statusCode).toBe(403);
    await getDb().update(userAiSettings).set({ provider: "ollama", baseUrl: null }).where(eq(userAiSettings.userId, stranger.id));
    expect((await resolveUserAiConfig(getDb(), stranger.id)).source).not.toBe("user");
    env({ OPENAI_BASE_URL: "http://litellm:4000/v1" });
    expect((await call("PUT", "/settings/ai", stranger, { provider: "openai_compatible", api_key: "made-up-123" })).statusCode).toBe(403);
    env({ OPENAI_BASE_URL: "https://api.openai.com/v1" });
    expect((await call("PUT", "/settings/ai", stranger, { provider: "openai_compatible", api_key: "own-key-123" })).statusCode).toBe(200);
    expect((await resolveUserAiConfig(getDb(), stranger.id)).source).toBe("user");
  });

  it("lets administrators switch personal AI keys off", async () => {
    expect((await call("PUT", "/settings/server/ai/personal", stranger, { allowed: false })).statusCode).toBe(403);
    await getDb().update(users).set({ isAdmin: true }).where(eq(users.id, owner.id));
    expect((await call("PUT", "/settings/server/ai/personal", owner, { allowed: false })).json().personal_allowed).toBe(false);
    expect((await resolveUserAiConfig(getDb(), stranger.id)).source).not.toBe("user");
    expect((await call("PUT", "/settings/ai", stranger, { provider: "gemini", api_key: "own-key-123" })).statusCode).toBe(403);
    await call("PUT", "/settings/server/ai/personal", owner, { allowed: true });
    await getDb().update(users).set({ isAdmin: false }).where(eq(users.id, owner.id));
    expect((await resolveUserAiConfig(getDb(), stranger.id)).source).toBe("user");
  });

  it("takes photos only as data, not as a tracking link", async () => {
    expect((await call("PATCH", "/auth/me", stranger, { avatar_url: "https://evil.test/pixel.gif" })).statusCode).toBe(400);
    expect((await call("PATCH", "/auth/me", stranger, { avatar_url: "data:image/png;base64,iVBORw0KGgo=" })).statusCode).toBe(200);
  });
});

describe("sessions", () => {
  it("end everywhere after a password change, on request and with the account", async () => {
    const p = await person("sessions");
    const next = (r: { json: () => { token: string } }) => ({ ...p, auth: { Authorization: `Bearer ${r.json().token}` } });
    expect((await call("POST", "/auth/password", p, { current_password: "wrong", new_password: "AnotherPassword1" })).statusCode).toBe(403);
    const changed = next(await call("POST", "/auth/password", p, { current_password: password, new_password: "AnotherPassword1" }));
    expect((await call("GET", "/auth/me", p)).statusCode).toBe(401);
    expect((await call("GET", "/auth/me", changed)).statusCode).toBe(200);
    expect((await call("POST", "/auth/login", undefined, { email: mail("sessions"), password })).statusCode).toBe(401);

    const fresh = next(await call("POST", "/auth/sign-out-everywhere", changed));
    expect((await call("GET", "/workouts", changed)).statusCode).toBe(401);
    expect((await call("DELETE", "/auth/me", fresh, { confirm: "DELETE", password: "AnotherPassword1" })).statusCode).toBe(200);
    expect((await call("GET", "/workouts", fresh)).statusCode).toBe(401);
  });

  it("does not let any website use the sign-in cookie", async () => {
    const r = await call("GET", "/auth/providers", undefined, undefined, { origin: "https://evil.test" });
    expect(r.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(r.headers["access-control-allow-origin"]).toBe("*");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["content-security-policy"]).toContain("object-src 'none'");
  });

  it("marks the cookie secure behind an https proxy", async () => {
    const r = await call("POST", "/auth/login", undefined, { email: mail("owner"), password }, { "x-forwarded-proto": "https" });
    expect(r.cookies[0]).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
  });
});

describe("accounts", () => {
  it("gives admin rights only for confirmed addresses once there is an administrator", async () => {
    env({ ADMIN_EMAILS: "boss@anvil.local" });
    const boss = await person("anyadmin");
    await getDb().update(users).set({ isAdmin: true }).where(eq(users.id, boss.id));
    expect(await newAccountIsAdmin("boss@anvil.local", false)).toBe(false);
    expect(await newAccountIsAdmin("boss@anvil.local", true)).toBe(true);
    expect(await newAccountIsAdmin("someone@anvil.local", true)).toBe(false);
    env({ ADMIN_EMAILS: "" });
  });

  it("locks out whoever took an address before its owner arrives through Authentik", async () => {
    const squatter = await person("squatted");
    const key = (await call("POST", "/api-keys", squatter, { name: "k", scopes: ["workouts:read"] })).json().key;
    await provisionOrLinkAuthentikUser(
      getDb(),
      { sub: `${tag}-real`, email: mail("squatted"), displayName: "Real", groups: [] },
      { ...getConfig(), AUTHENTIK_ALLOWED_GROUPS: "" }
    );
    expect((await call("GET", "/auth/me", squatter)).statusCode).toBe(401);
    expect((await call("GET", "/workouts", { ...squatter, auth: { Authorization: `Bearer ${key}` } })).statusCode).toBe(401);
    expect((await call("POST", "/auth/login", undefined, { email: mail("squatted"), password })).statusCode).toBe(401);
  });

  it("refuses to run as a public service with example secrets", () => {
    const cfg = { ...getConfig(), HOSTED_SERVICE: true };
    expect(hostedProblems({ ...cfg, JWT_SECRET: "change-me-to-a-long-random-jwt-secret-at-least-32-chars" }).length).toBeGreaterThan(2);
    expect(
      hostedProblems({
        ...cfg,
        JWT_SECRET: "a".repeat(40),
        APP_ENCRYPTION_KEY: "b".repeat(40),
        DATABASE_URL: "postgresql://x",
        PUBLIC_BASE_URL: "https://fit.test",
        ADMIN_EMAILS: "boss@anvil.local",
      })
    ).toEqual([]);
  });
});

describe("password guessing", () => {
  it("is stopped per address and account, and forged proxy headers do not help", async () => {
    env({ RATE_LIMIT: "true" });
    resetRateLimitsForTests();
    const guess = (ip: string, pw = "wrong", email = mail("owner")) =>
      call("POST", "/auth/login", undefined, { email, password: pw }, { "x-forwarded-for": ip });
    for (let i = 0; i < 10; i++) expect((await guess("203.0.113.7")).statusCode).toBe(401);
    const blocked = await guess("203.0.113.7", password);
    expect(blocked.statusCode).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    // The real address is the last one a trusted proxy added
    expect((await guess("198.51.100.1, 203.0.113.7", password)).statusCode).toBe(429);
    // The owner at home still gets in, and other accounts are not affected
    expect((await guess("198.51.100.9", password)).statusCode).toBe(200);
    expect((await guess("203.0.113.7", password, mail("stranger"))).statusCode).toBe(200);
    // One IPv6 home counts as one address
    for (let i = 0; i < 10; i++) await guess(`2001:db8:1:2::${i}`);
    expect((await guess("2001:db8:1:2:ffff::1", password)).statusCode).toBe(429);
    env({ RATE_LIMIT: "false" });
  });
});
