import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { eq, inArray } from "drizzle-orm";
import { buildApp } from "../app.js";
import { resetConfigForTests } from "../config.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { nutritionGoals, users } from "../db/schema.js";
import { setAuthentikFetchForTests } from "../services/authentik.js";

const ISSUER = "https://auth.home.lan/application/o/ironspark/";
const AUTH_EP = "https://auth.home.lan/application/o/authorize/";
const TOKEN_EP = "https://auth.home.lan/application/o/token/";
const UI_EP = "https://auth.home.lan/application/o/userinfo/";

function makeIdToken(payload: Record<string, unknown>): string {
  const h = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const p = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${h}.${p}.sig`;
}

let app: FastifyInstance;
const ts = Date.now();
const fitnessEmail = `ak-fitness-${ts}@home.lan`;
const comboEmail = `ak-combo-${ts}@home.lan`;
const localEmail = `ak-local-${ts}@home.lan`;
const proxyEmail = `ak-proxy-${ts}@home.lan`;
const openGroupEmail = `ak-open-${ts}@home.lan`;
const createdEmails = [fitnessEmail, comboEmail, localEmail, proxyEmail, openGroupEmail];

let currentMockClaims: Record<string, unknown> = {};
const savedEnv = { ...process.env };

beforeAll(async () => {
  process.env.AUTHENTIK_ENABLED = "true";
  process.env.AUTHENTIK_ISSUER_URL = ISSUER;
  process.env.AUTHENTIK_CLIENT_ID = "ironspark-client";
  process.env.AUTHENTIK_CLIENT_SECRET = "ironspark-secret";
  process.env.AUTHENTIK_PUBLIC_BASE_URL = "https://fitness.home.lan";
  process.env.AUTHENTIK_ALLOWED_GROUPS = "fitness,jellyfin + fitness";
  process.env.AUTHENTIK_AUTO_REGISTER = "true";
  process.env.AUTHENTIK_TRUST_PROXY_HEADERS = "true";
  resetConfigForTests();

  setAuthentikFetchForTests(async (url) => {
    if (url.endsWith("/.well-known/openid-configuration")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          authorization_endpoint: AUTH_EP,
          token_endpoint: TOKEN_EP,
          userinfo_endpoint: UI_EP,
        }),
        text: async () => "",
      };
    }
    if (url === TOKEN_EP) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: "mock-access-token",
          id_token: makeIdToken(currentMockClaims),
        }),
        text: async () => "",
      };
    }
    if (url === UI_EP) {
      return {
        ok: true,
        status: 200,
        json: async () => currentMockClaims,
        text: async () => "",
      };
    }
    return { ok: false, status: 404, json: async () => ({}), text: async () => "not found" };
  });

  await runMigrations();
  app = await buildApp({ logger: false });
  await app.ready();
});

afterAll(async () => {
  setAuthentikFetchForTests(null);
  process.env = savedEnv;
  resetConfigForTests();
  const db = getDb();
  await db.delete(users).where(inArray(users.email, createdEmails));
  await app.close();
  await closeDb();
});

async function startOidc(platform: "web" | "android" = "web"): Promise<string> {
  const res = await app.inject({
    method: "GET",
    url: `/api/v1/auth/authentik/start?platform=${platform}`,
  });
  expect(res.statusCode).toBe(302);
  const loc = new URL(res.headers.location as string);
  expect(`${loc.origin}${loc.pathname}`).toBe(AUTH_EP);
  expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
  expect(loc.searchParams.get("scope")).toContain("groups");
  const state = loc.searchParams.get("state");
  expect(state).toBeTruthy();
  return state!;
}

describe("Authentik OIDC & Proxy Auth Integration", () => {
  it("exposes Authentik provider metadata cleanly", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/auth/providers" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      local_enabled: true,
      authentik: {
        enabled: true,
        label: "Sign in with Authentik",
        proxy_auth: true,
      },
    });
  });

  it("provisions user in 'fitness' group with nutrition goals and issues valid JWT", async () => {
    const state = await startOidc("web");
    currentMockClaims = {
      sub: `ak-sub-fit-${ts}`,
      email: fitnessEmail,
      name: "Fitness Member",
      groups: ["fitness"],
    };

    const cb = await app.inject({
      method: "GET",
      url: `/api/v1/auth/authentik/callback?code=code123&state=${encodeURIComponent(state)}`,
    });
    expect(cb.statusCode).toBe(302);
    const loc = cb.headers.location as string;
    expect(loc.startsWith("https://fitness.home.lan/#auth_token=")).toBe(true);
    const hashParams = new URLSearchParams(loc.split("#")[1]);
    const token = hashParams.get("auth_token")!;
    expect(token).toBeTruthy();

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe(fitnessEmail);
    expect(me.json().user.auth_provider).toBe("authentik");

    // Confirm default/training/rest nutrition goals were seeded
    const goals = await getDb()
      .select()
      .from(nutritionGoals)
      .where(eq(nutritionGoals.userId, me.json().user.id));
    expect(goals).toHaveLength(3);

    // Confirm local password login cannot authenticate an OIDC-only account
    const badPw = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { email: fitnessEmail, password: "anything-password" },
    });
    expect(badPw.statusCode).toBe(401);
  });

  it("allows user in 'jellyfin + fitness' group and supports Android deep-link callback", async () => {
    const state = await startOidc("android");
    currentMockClaims = {
      sub: `ak-sub-combo-${ts}`,
      email: comboEmail,
      name: "Combo Member",
      groups: ["jellyfin + fitness"],
    };

    const cb = await app.inject({
      method: "GET",
      url: `/api/v1/auth/authentik/callback?code=code456&state=${encodeURIComponent(state)}`,
    });
    expect(cb.statusCode).toBe(302);
    const loc = cb.headers.location as string;
    expect(loc.startsWith("com.ironspark.app://auth/callback#auth_token=")).toBe(true);
  });

  it("rejects Authentik user outside allowed groups", async () => {
    const state = await startOidc("web");
    currentMockClaims = {
      sub: `ak-sub-deny-${ts}`,
      email: `denied-${ts}@home.lan`,
      name: "Denied User",
      groups: ["jellyfin-only"],
    };

    const cb = await app.inject({
      method: "GET",
      url: `/api/v1/auth/authentik/callback?code=code789&state=${encodeURIComponent(state)}`,
    });
    expect(cb.statusCode).toBe(302);
    const loc = cb.headers.location as string;
    expect(loc).toContain("#auth_error=");
    const hashParams = new URLSearchParams(loc.split("#")[1]);
    expect(hashParams.get("auth_error")).toContain("not in an allowed group");
  });

  it("links an existing local account seamlessly by email on Authentik login", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: localEmail, password: "LocalPassword123!", display_name: "Local First" },
    });
    expect(reg.statusCode).toBe(201);
    const localId = reg.json().user.id;

    const state = await startOidc("web");
    currentMockClaims = {
      sub: `ak-sub-link-${ts}`,
      email: localEmail,
      name: "Linked Name",
      groups: ["fitness"],
    };

    const cb = await app.inject({
      method: "GET",
      url: `/api/v1/auth/authentik/callback?code=codelink&state=${encodeURIComponent(state)}`,
    });
    expect(cb.statusCode).toBe(302);
    const hashParams = new URLSearchParams((cb.headers.location as string).split("#")[1]);
    const token = hashParams.get("auth_token")!;

    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.id).toBe(localId);
    expect(me.json().user.auth_provider).toBe("authentik");
  });

  it("authenticates via opt-in Authentik forward-auth proxy headers", async () => {
    const ok = await app.inject({
      method: "POST",
      url: "/api/v1/auth/authentik/proxy",
      headers: {
        "x-authentik-uid": `proxy-uid-${ts}`,
        "x-authentik-email": proxyEmail,
        "x-authentik-name": "Proxy User",
        "x-authentik-groups": "other|jellyfin + fitness",
      },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.email).toBe(proxyEmail);
    expect(ok.json().token).toBeTruthy();

    const denied = await app.inject({
      method: "POST",
      url: "/api/v1/auth/authentik/proxy",
      headers: {
        "x-authentik-uid": `proxy-bad-${ts}`,
        "x-authentik-email": `proxy-bad-${ts}@home.lan`,
        "x-authentik-groups": "guests",
      },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("allows any Authentik user when AUTHENTIK_ALLOWED_GROUPS is empty (default)", async () => {
    const prevGroups = process.env.AUTHENTIK_ALLOWED_GROUPS;
    process.env.AUTHENTIK_ALLOWED_GROUPS = "";
    resetConfigForTests();
    try {
      const state = await startOidc("web");
      currentMockClaims = {
        sub: `ak-sub-open-${ts}`,
        email: openGroupEmail,
        name: "Open Group Member",
        groups: [],
      };

      const cb = await app.inject({
        method: "GET",
        url: `/api/v1/auth/authentik/callback?code=codeopen&state=${encodeURIComponent(state)}`,
      });
      expect(cb.statusCode).toBe(302);
      const loc = cb.headers.location as string;
      expect(loc.startsWith("https://fitness.home.lan/#auth_token=")).toBe(true);
      const hashParams = new URLSearchParams(loc.split("#")[1]);
      const token = hashParams.get("auth_token")!;
      expect(token).toBeTruthy();

      const me = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().user.email).toBe(openGroupEmail);
    } finally {
      if (prevGroups === undefined) delete process.env.AUTHENTIK_ALLOWED_GROUPS;
      else process.env.AUTHENTIK_ALLOWED_GROUPS = prevGroups;
      resetConfigForTests();
    }
  });
});
