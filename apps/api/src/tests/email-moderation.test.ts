import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, like } from "drizzle-orm";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase } from "../db/seed.js";
import { exercises, serverSettings, users } from "../db/schema.js";
import { setMailTransportForTests, type Message } from "../services/mail.js";

const tag = `mail-${Date.now()}`;
const mail = (n: string) => `${tag}-${n}@anvil.local`;
const password = "StrongPassword123!";
type Person = { id: string; auth: Record<string, string> };
let app: FastifyInstance;
let admin: Person;
let sent: Message[] = [];

const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, who?: Person, payload?: object) =>
  app.inject({ method, url: `/api/v1${url}`, headers: who?.auth ?? {}, ...(payload ? { payload } : {}) });
const asPerson = (r: { json: () => { user: { id: string }; token: string } }): Person => ({
  id: r.json().user.id,
  auth: { Authorization: `Bearer ${r.json().token}` },
});
const register = (name: string, pw = password) =>
  call("POST", "/auth/register", undefined, { email: mail(name), password: pw, display_name: name });
const login = (name: string, pw = password) => call("POST", "/auth/login", undefined, { email: mail(name), password: pw });
const lastCode = () => /\n(\d{6})\n/.exec(sent.at(-1)!.text)![1];
const other = (code: string) => (code === "111111" ? "222222" : "111111");

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
  await getDb().delete(serverSettings).where(eq(serverSettings.key, "mail"));
  app = await buildApp({ logger: false });
  await app.ready();
  setMailTransportForTests(async (m) => void sent.push(m));
  admin = asPerson(await register("admin"));
  await getDb().update(users).set({ isAdmin: true }).where(eq(users.id, admin.id));
});
afterAll(async () => {
  setMailTransportForTests(null);
  await getDb().delete(serverSettings).where(eq(serverSettings.key, "mail"));
  const mine = await getDb().select({ id: users.id }).from(users).where(like(users.email, `${tag}%`));
  for (const u of mine) await getDb().delete(users).where(eq(users.id, u.id));
  await app.close();
  await closeDb();
});

describe("email settings", () => {
  it("are for administrators and never return the password", async () => {
    const plain = asPerson(await register("plain"));
    expect((await call("GET", "/admin/mail", plain)).statusCode).toBe(403);
    expect((await call("GET", "/auth/providers")).json().password_reset).toBe(false);
    expect((await call("POST", "/auth/password/forgot", undefined, { email: mail("plain") })).statusCode).toBe(503);

    const smtp = { host: "smtp.example.com", port: 587, user: "u", password: "smtp-secret", from: "anvil@example.com" };
    const saved = await call("PUT", "/admin/mail", admin, smtp);
    expect(saved.json()).toMatchObject({ configured: true, confirm_sign_ups: true, has_password: true });
    expect(saved.body).not.toContain("smtp-secret");
    // Another host must not get the saved password
    const { password: _drop, ...noPassword } = smtp;
    expect((await call("PUT", "/admin/mail", admin, { ...noPassword, host: "evil.test" })).json().has_password).toBe(false);
    await call("PUT", "/admin/mail", admin, smtp);
    expect((await call("POST", "/admin/mail/test", admin)).json().sent_to).toBe(mail("admin"));
  });
});

describe("confirming an address", () => {
  it("creates the account only with the right code, once", async () => {
    const r = await register("new");
    expect(r.statusCode).toBe(202);
    expect(r.json().token).toBeUndefined();
    expect((await login("new")).statusCode).toBe(401);
    const { ticket } = r.json().confirm;
    const code = lastCode();
    expect(sent.at(-1)!.to).toBe(mail("new"));
    expect((await call("POST", "/auth/register/confirm", undefined, { ticket, code: other(code) })).statusCode).toBe(400);
    expect((await call("POST", "/auth/register/confirm", undefined, { ticket, code })).statusCode).toBe(201);
    expect((await call("POST", "/auth/register/confirm", undefined, { ticket, code })).statusCode).toBe(400);
    expect((await login("new")).statusCode).toBe(200);
  });

  it("answers the same for a taken address and tells only its owner", async () => {
    const r = await register("new", "AttackerPassword1");
    expect(r.statusCode).toBe(202);
    expect(Object.keys(r.json().confirm)).toEqual(["ticket", "email"]);
    expect(sent.at(-1)!.subject).toMatch(/already have/);
    expect((await login("new")).statusCode).toBe(200);
  });

  it("gives up after five wrong codes", async () => {
    const { ticket } = (await register("guess")).json().confirm;
    const code = lastCode();
    for (let i = 0; i < 5; i++) await call("POST", "/auth/register/confirm", undefined, { ticket, code: other(code) });
    expect((await call("POST", "/auth/register/confirm", undefined, { ticket, code })).statusCode).toBe(400);
  });

  it("does not mix up two people signing up with one address", async () => {
    const attacker = (await register("both", "AttackerPassword1")).json().confirm.ticket;
    const owner = (await register("both")).json().confirm.ticket;
    const ownersCode = lastCode();
    expect((await call("POST", "/auth/register/confirm", undefined, { ticket: attacker, code: ownersCode })).statusCode).toBe(400);
    expect((await call("POST", "/auth/register/confirm", undefined, { ticket: owner, code: ownersCode })).statusCode).toBe(201);
    expect((await login("both", "AttackerPassword1")).statusCode).toBe(401);
  });
});

describe("a forgotten password", () => {
  it("can be replaced with a code, which ends all sessions and API keys", async () => {
    const p = asPerson(await login("new"));
    const key = (await call("POST", "/api-keys", p, { name: "k", scopes: ["workouts:read"] })).json().key;
    const { ticket } = (await call("POST", "/auth/password/forgot", undefined, { email: mail("new") })).json();
    const body = { ticket, code: lastCode(), new_password: "BrandNewPassword1" };
    expect((await call("POST", "/auth/register/confirm", undefined, body)).statusCode).toBe(400);
    expect((await call("POST", "/auth/password/reset", undefined, body)).statusCode).toBe(200);
    expect((await call("GET", "/auth/me", p)).statusCode).toBe(401);
    expect((await call("GET", "/workouts", { id: "", auth: { Authorization: `Bearer ${key}` } })).statusCode).toBe(401);
    expect((await login("new")).statusCode).toBe(401);
    expect((await login("new", "BrandNewPassword1")).statusCode).toBe(200);
  });

  it("does not reveal whether an account exists", async () => {
    sent = [];
    const r = await call("POST", "/auth/password/forgot", undefined, { email: mail("nobody") });
    expect(r.statusCode).toBe(202);
    expect(Object.keys(r.json())).toEqual(["ticket"]);
    expect(sent).toHaveLength(0);
  });
});

describe("moderation", () => {
  it("lets administrators review reports, remove content and suspend accounts", async () => {
    await call("PUT", "/admin/mail", admin, { confirm_sign_ups: false });
    const bad = asPerson(await register("bad"));
    const viewer = asPerson(await register("viewer"));
    const [ex] = await getDb().select().from(exercises).limit(1);
    const share = async (title: string) =>
      (
        await call("POST", "/workouts", bad, { title, visibility: "public", exercises: [{ exercise_id: ex.id, sets: [{ weight_kg: 50, reps: 5 }] }] })
      ).json().post_id as string;
    const post = await share("Rude title");
    const second = await share("Second");
    for (const who of [viewer, admin]) {
      await call("POST", "/social/reports", who, { target_type: "post", target_id: post, reason: "harassment", details: "rude" });
    }

    for (const url of ["/admin/moderation/reports", "/admin/moderation/users"]) {
      expect((await call("GET", url, viewer)).statusCode).toBe(403);
    }
    expect((await call("DELETE", `/admin/moderation/content/post/${post}`, viewer)).statusCode).toBe(403);
    expect((await call("POST", `/admin/moderation/users/${bad.id}/suspend`, viewer, {})).statusCode).toBe(403);

    type Item = { target_id: string; content: { text: string }; reports: unknown[]; author: { id: string } };
    const open = async () =>
      ((await call("GET", "/admin/moderation/reports", admin)).json().items as Item[]).filter((i) => i.author?.id === bad.id);
    const [item] = await open();
    expect(item).toMatchObject({ target_id: post, content: { text: "Rude title" } });
    expect(item.reports).toHaveLength(2);

    expect((await call("DELETE", `/admin/moderation/content/post/${post}`, admin)).statusCode).toBe(200);
    expect((await call("GET", `/social/posts/${post}`, viewer)).statusCode).toBe(404);
    expect(await open()).toHaveLength(0);

    expect((await call("GET", `/social/posts/${second}`, viewer)).statusCode).toBe(200);
    const key = (await call("POST", "/api-keys", bad, { name: "k", scopes: ["workouts:read"] })).json().key;
    const suspended = await call("POST", `/admin/moderation/users/${bad.id}/suspend`, admin, { reason: "Harassment" });
    expect(suspended.json().user.suspended_reason).toBe("Harassment");
    expect((await call("GET", "/auth/me", bad)).statusCode).toBe(401);
    expect((await call("GET", "/workouts", { id: "", auth: { Authorization: `Bearer ${key}` } })).statusCode).toBe(401);
    const denied = await login("bad");
    expect(denied.statusCode).toBe(403);
    expect(denied.json().message).toContain("Harassment");
    expect((await call("GET", `/social/posts/${second}`, viewer)).statusCode).toBe(404);
    expect((await call("GET", `/social/profile/${bad.id}`, viewer)).statusCode).toBe(404);
    expect((await call("GET", "/social/feed?scope=all&limit=50", viewer)).body).not.toContain(second);
    expect((await call("GET", "/social/users/search?q=bad", viewer)).body).not.toContain(bad.id);
    expect((await call("GET", "/admin/moderation/users", admin)).body).toContain(bad.id);

    await call("DELETE", `/admin/moderation/users/${bad.id}/suspend`, admin);
    expect((await login("bad")).statusCode).toBe(200);
    expect((await call("GET", `/social/posts/${second}`, viewer)).statusCode).toBe(200);
    expect((await call("POST", `/admin/moderation/users/${admin.id}/suspend`, admin, {})).statusCode).toBe(403);
  });
});
