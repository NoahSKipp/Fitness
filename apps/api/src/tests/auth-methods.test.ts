import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, like } from "drizzle-orm";
import { buildApp } from "../app.js";
import { resetConfigForTests } from "../config.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { nutritionGoals, serverSettings, users } from "../db/schema.js";
import { setAuthentikFetchForTests } from "../services/authentik.js";

const savedEnv = { ...process.env };
const tag = `am-${Date.now()}`;
const mail = (name: string) => `${tag}-${name}@anvil.local`;
const password = "StrongPassword123!";
const B = "/api/v1/auth";
const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const START = `${B}/google/start?challenge=${challenge}`;
let app: FastifyInstance;
let claims: Record<string, unknown> = {};
let admin = { id: "", auth: { Authorization: "" } };
let member = { id: "", auth: { Authorization: "" } };

const google = (name: string, extra = {}) => ({
  iss: "https://accounts.google.com", aud: "gid", exp: Date.now() / 1000 + 600, sub: `${tag}-${name}`, email: mail(name), email_verified: true, name, ...extra,
});
const post = (url: string, payload: object = {}, headers = {}) => app.inject({ method: "POST", url: B + url, payload, headers });
const put = (payload: object, headers = admin.auth) => app.inject({ method: "PUT", url: "/api/v1/admin/auth", payload, headers });
const providers = async () => (await app.inject({ url: `${B}/providers` })).json();
const hash = (res: { headers: Record<string, unknown> }) => new URLSearchParams(String(res.headers.location).split("#")[1]);

async function person(name: string) {
  const r = await post("/register", { email: mail(name), password, display_name: name });
  return { id: r.json().user.id as string, auth: { Authorization: `Bearer ${r.json().token}` } };
}
/** Goes to Google and back; `cookie` false is another browser than the one that started. */
async function viaGoogle(who: Record<string, unknown>, start = START, cookie = true) {
  claims = who;
  const s = await app.inject({ url: start });
  const to = new URL(String(s.headers.location));
  expect(to.origin).toBe("https://google.test");
  expect(to.searchParams.get("redirect_uri")).toBe("https://fit.test/api/v1/auth/google/callback");
  const c = s.cookies.find((x) => x.name === "anvil_oauth")!;
  expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });
  const back = hash(
    await app.inject({ url: `${B}/google/callback?code=x&state=${to.searchParams.get("state")}`, cookies: cookie ? { anvil_oauth: c.value } : {} })
  );
  const code = back.get("auth_code");
  if (code) {
    expect((await post("/exchange", { code, verifier: "w".repeat(43) })).statusCode).toBe(401);
    back.set("auth_token", (await post("/exchange", { code, verifier })).json().token);
  }
  return back;
}

beforeAll(async () => {
  Object.assign(process.env, {
    PUBLIC_BASE_URL: "https://fit.test", AUTHENTIK_ENABLED: "true", AUTHENTIK_ISSUER_URL: "https://ak.test/o/anvil",
    AUTHENTIK_CLIENT_ID: "ak", AUTHENTIK_TRUST_PROXY_HEADERS: "true", GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "",
  });
  resetConfigForTests();
  setAuthentikFetchForTests(async (url) => {
    const json = url.includes(".well-known")
      ? { authorization_endpoint: url.includes("google") ? "https://google.test/auth" : "https://ak.test/authorize/", token_endpoint: "https://token.test" }
      : { access_token: "a", id_token: `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s` };
    return { ok: true, status: 200, json: async () => json, text: async () => "" };
  });
  await runMigrations();
  app = await buildApp({ logger: false });
  await app.ready();
  await getDb().delete(serverSettings).where(eq(serverSettings.key, "auth_methods"));
  admin = await person("admin");
  member = await person("member");
  await getDb().update(users).set({ isAdmin: true }).where(eq(users.id, admin.id));
  await getDb().update(users).set({ isAdmin: false }).where(eq(users.id, member.id));
});
beforeEach(async () => {
  await getDb().delete(serverSettings).where(eq(serverSettings.key, "auth_methods"));
  await put({ google: { client_id: "gid", client_secret: "very-secret" } });
});
afterAll(async () => {
  setAuthentikFetchForTests(null);
  process.env = savedEnv;
  resetConfigForTests();
  await getDb().delete(serverSettings).where(eq(serverSettings.key, "auth_methods"));
  await getDb().delete(users).where(like(users.email, `${tag}%`));
  await app.close();
  await closeDb();
});

describe("Google sign-in", () => {
  it("creates an account, finds it again and refuses a login from another browser", async () => {
    const first = await viaGoogle(google("gina"));
    const me = await app.inject({ url: `${B}/me`, headers: { Authorization: `Bearer ${first.get("auth_token")}` } });
    expect(me.json().user).toMatchObject({ email: mail("gina"), auth_provider: "google", google_connected: true, is_admin: false });
    expect(await getDb().select().from(nutritionGoals).where(eq(nutritionGoals.userId, me.json().user.id))).toHaveLength(3);
    // Same person after changing their address at Google
    expect((await viaGoogle(google("gina", { email: mail("gina-new") }))).get("auth_token")).toBeTruthy();
    const other = await viaGoogle(google("gina"), undefined, false);
    expect(other.get("auth_token")).toBeNull();
    expect(other.get("auth_error")).toMatch(/expired/);
    expect((await app.inject({ method: "DELETE", url: `${B}/google/link`, headers: { Authorization: `Bearer ${first.get("auth_token")}` } })).statusCode).toBe(409);
  });

  it("sends old apps without a challenge away instead of putting a session into the address", async () => {
    expect(hash(await app.inject({ url: `${B}/google/start` })).get("auth_error")).toMatch(/update the app/);
  });

  it("does not trust unconfirmed addresses or tokens for another app", async () => {
    expect((await viaGoogle(google("eve", { email_verified: false }))).get("auth_error")).toMatch(/confirmed/);
    expect((await viaGoogle(google("eve", { aud: "other" }))).get("auth_error")).toMatch(/did not match/);
  });

  it("connects to an existing account only from inside that account", async () => {
    const taken = await viaGoogle(google("member"));
    expect(taken.get("auth_token")).toBeNull();
    expect(taken.get("auth_error")).toMatch(/already an account/);

    const { path } = (await post("/google/link/start", {}, member.auth)).json();
    const token = (await viaGoogle(google("member"), path)).get("link_token");
    expect((await post("/google/link", { token }, admin.auth)).statusCode).toBe(400);
    // These tickets are no login
    expect((await app.inject({ url: `${B}/me`, headers: { Authorization: `Bearer ${token}` } })).statusCode).toBe(401);
    expect((await post("/google/link", { token }, member.auth)).json().user.google_connected).toBe(true);
    expect((await viaGoogle(google("member"))).get("auth_token")).toBeTruthy();

    const again = (await post("/google/link/start", {}, admin.auth)).json().path;
    const second = (await viaGoogle(google("member"), again)).get("link_token");
    expect((await post("/google/link", { token: second }, admin.auth)).statusCode).toBe(409);

    expect((await app.inject({ method: "DELETE", url: `${B}/google/link`, headers: member.auth })).json().user.google_connected).toBe(false);
  });
});

describe("sign-in methods", () => {
  it("are for administrators only and never show the secret", async () => {
    expect((await put({ local: { login: false } }, member.auth)).statusCode).toBe(403);
    expect((await app.inject({ url: "/api/v1/admin/auth", headers: member.auth })).statusCode).toBe(403);
    const view = await app.inject({ url: "/api/v1/admin/auth", headers: admin.auth });
    expect(view.json()).toMatchObject({
      google: { configured: true, has_secret: true, client_id: "gid" },
      google_redirect_uri: "https://fit.test/api/v1/auth/google/callback",
    });
    expect(view.body).not.toContain("very-secret");
    expect((await put({ google: { client_id: "another" } })).statusCode).toBe(400);
  });

  it("switches password sign-in off for everyone but administrators", async () => {
    await put({ local: { login: false } });
    expect(await providers()).toMatchObject({ local_enabled: false, registration_enabled: false });
    expect((await post("/login", { email: mail("member"), password })).statusCode).toBe(403);
    expect((await post("/login", { email: mail("member"), password: "wrong" })).statusCode).toBe(401);
    expect((await post("/login", { email: mail("admin"), password })).statusCode).toBe(200);
    expect((await post("/register", { email: mail("x"), password, display_name: "x" })).statusCode).toBe(403);
    expect((await put({ google: { login: false }, authentik: { login: false } })).statusCode).toBe(400);
  });

  it("can stop new sign-ups with Google while old accounts keep working", async () => {
    await put({ google: { register: false } });
    expect((await viaGoogle(google("nora"))).get("auth_error")).toMatch(/turned off/);
    expect((await viaGoogle(google("gina"))).get("auth_token")).toBeTruthy();
    await put({ google: { login: false } });
    expect(hash(await app.inject({ url: START })).get("auth_error")).toMatch(/not turned on/);
  });

  it("sends people to Authentik's own sign-up page and back", async () => {
    expect((await put({ authentik: { register_url: "javascript:alert(1)" } })).statusCode).toBe(400);
    await put({ authentik: { register_url: "https://ak.test/if/flow/enroll/" } });
    const up = new URL(String((await app.inject({ url: `${B}/authentik/start?mode=register` })).headers.location));
    expect(up.pathname).toBe("/if/flow/enroll/");
    expect(up.searchParams.get("next")).toMatch(/^\/authorize\/\?response_type=code/);
    const login = new URL(String((await app.inject({ url: `${B}/authentik/start` })).headers.location));
    expect(login.pathname).toBe("/authorize/");
  });

  it("leaves Authentik out when switched off or on a hosted server", async () => {
    const proxy = () => post("/authentik/proxy", {}, { "x-authentik-email": mail("px"), "x-authentik-uid": `${tag}-px` });
    await put({ authentik: { login: false } });
    expect((await providers()).authentik).toMatchObject({ enabled: false, proxy_auth: false });
    expect((await proxy()).statusCode).toBe(404);
    await put({ authentik: { login: true, register: false } });
    expect((await proxy()).statusCode).toBe(403);
    await put({ authentik: { register: true } });
    process.env.HOSTED_SERVICE = "true";
    resetConfigForTests();
    expect((await providers()).authentik).toMatchObject({ enabled: false, register: false, proxy_auth: false });
    expect((await proxy()).statusCode).toBe(404);
    expect((await app.inject({ url: `${B}/authentik/start` })).statusCode).toBe(404);
    delete process.env.HOSTED_SERVICE;
    resetConfigForTests();
  });
});
