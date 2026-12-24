import crypto from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/client.js";
import { apiKeys, users } from "../db/schema.js";
import { newAccountIsAdmin } from "./admin-rights.js";
import { createUser } from "./new-user.js";

export interface OidcMetadata {
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
}

export interface AuthentikProfile {
  sub: string;
  email: string;
  displayName: string;
  groups: string[];
}

export interface AuthentikError extends Error {
  statusCode?: number;
  code?: string;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text: () => Promise<string>;
}>;

let customFetchForTests: FetchLike | null = null;
const discoveryCache = new Map<string, { data: OidcMetadata; expiresAt: number }>();

export function setAuthentikFetchForTests(fn: FetchLike | null): void {
  customFetchForTests = fn;
  discoveryCache.clear();
}

function getFetch(): FetchLike {
  return customFetchForTests ?? (fetch as unknown as FetchLike);
}

export function isAuthentikConfigured(cfg: AppConfig): boolean {
  return (
    cfg.AUTHENTIK_ENABLED &&
    Boolean(cfg.AUTHENTIK_ISSUER_URL.trim()) &&
    Boolean(cfg.AUTHENTIK_CLIENT_ID.trim())
  );
}

export function parseAllowedGroups(raw: string): string[] {
  return raw
    .split(",")
    .map((g) => g.trim().toLowerCase())
    .filter(Boolean);
}

export function extractGroups(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((g) => String(g).trim()).filter(Boolean);
  }
  if (typeof raw === "string") {
    return raw
      .split(/[|,]/)
      .map((g) => g.trim())
      .filter(Boolean);
  }
  return [];
}

export function isUserInAllowedGroups(userGroups: string[], allowedGroups: string[]): boolean {
  if (allowedGroups.length === 0) return true;
  const userSet = new Set(userGroups.map((g) => g.trim().toLowerCase()).filter(Boolean));
  return allowedGroups.some((allowed) => userSet.has(allowed));
}

export async function discoverOidcMetadata(issuerUrl: string, name = "Authentik"): Promise<OidcMetadata> {
  const normalized = issuerUrl.trim().replace(/\/+$/, "");
  const cached = discoveryCache.get(normalized);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const discoveryUrl = `${normalized}/.well-known/openid-configuration`;
  const res = await getFetch()(discoveryUrl, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const err: AuthentikError = new Error(
      `${name} OIDC discovery failed (HTTP ${res.status}) at ${discoveryUrl}`
    );
    err.statusCode = 502;
    err.code = "oidc_discovery_failed";
    throw err;
  }

  const doc = (await res.json()) as Partial<OidcMetadata>;
  if (!doc.authorization_endpoint || !doc.token_endpoint) {
    const err: AuthentikError = new Error(
      `${name} OIDC discovery document missing authorization_endpoint or token_endpoint.`
    );
    err.statusCode = 502;
    err.code = "oidc_invalid_metadata";
    throw err;
  }

  const meta: OidcMetadata = {
    authorization_endpoint: doc.authorization_endpoint,
    token_endpoint: doc.token_endpoint,
    userinfo_endpoint: doc.userinfo_endpoint,
  };
  discoveryCache.set(normalized, { data: meta, expiresAt: Date.now() + 10 * 60 * 1000 });
  return meta;
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  return { codeVerifier, codeChallenge };
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split(".");
  if (parts.length < 2) return {};
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Trades the code from the login redirect for tokens. Works with any OpenID Connect provider. */
export async function exchangeOidcCode(args: {
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{ meta: OidcMetadata; accessToken?: string; idClaims: Record<string, unknown> }> {
  const meta = await discoverOidcMetadata(args.issuer, args.name);
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: args.code,
    redirect_uri: args.redirectUri,
    client_id: args.clientId,
    code_verifier: args.codeVerifier,
  });
  if (args.clientSecret) form.set("client_secret", args.clientSecret);

  const tokenRes = await getFetch()(meta.token_endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: form.toString(),
  });
  if (!tokenRes.ok) {
    const bodyText = await tokenRes.text().catch(() => "");
    const err: AuthentikError = new Error(
      `${args.name} token exchange failed (HTTP ${tokenRes.status})${bodyText ? `: ${bodyText.slice(0, 200)}` : ""}`
    );
    err.statusCode = 401;
    err.code = "oidc_token_failed";
    throw err;
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string; id_token?: string };
  return {
    meta,
    accessToken: tokenJson.access_token,
    idClaims: tokenJson.id_token ? decodeJwtPayload(tokenJson.id_token) : {},
  };
}

export async function exchangeCodeForProfile(args: {
  cfg: AppConfig;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<AuthentikProfile> {
  const { cfg, code, codeVerifier, redirectUri } = args;
  const { meta, accessToken, idClaims } = await exchangeOidcCode({
    name: "Authentik",
    issuer: cfg.AUTHENTIK_ISSUER_URL,
    clientId: cfg.AUTHENTIK_CLIENT_ID.trim(),
    clientSecret: cfg.AUTHENTIK_CLIENT_SECRET.trim(),
    code,
    codeVerifier,
    redirectUri,
  });

  let userinfoClaims: Record<string, unknown> = {};
  if (meta.userinfo_endpoint && accessToken) {
    const uiRes = await getFetch()(meta.userinfo_endpoint, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });
    if (uiRes.ok) {
      userinfoClaims = ((await uiRes.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    }
  }

  const merged: Record<string, unknown> = { ...idClaims, ...userinfoClaims };
  const sub = String(merged.sub ?? idClaims.sub ?? "").trim();
  const preferred = String(merged.preferred_username ?? "").trim();
  const rawEmail = String(merged.email ?? "").trim();
  const email = rawEmail || (preferred.includes("@") ? preferred : "");
  const displayName = String(merged.name ?? preferred ?? email.split("@")[0] ?? "Athlete").trim();
  const groups = Array.from(
    new Set([...extractGroups(idClaims.groups), ...extractGroups(userinfoClaims.groups)])
  );

  if (!sub || !email) {
    const err: AuthentikError = new Error(
      "Authentik response missing required sub or email claim. Ensure openid, profile, email, and groups scopes are enabled."
    );
    err.statusCode = 400;
    err.code = "oidc_missing_claims";
    throw err;
  }

  return {
    sub,
    email: email.toLowerCase(),
    displayName: displayName || "Athlete",
    groups,
  };
}

export async function provisionOrLinkAuthentikUser(
  db: Database,
  profile: AuthentikProfile,
  cfg: AppConfig
): Promise<typeof users.$inferSelect> {
  const allowedGroups = parseAllowedGroups(cfg.AUTHENTIK_ALLOWED_GROUPS);
  if (!isUserInAllowedGroups(profile.groups, allowedGroups)) {
    const err: AuthentikError = new Error(
      "Access denied: your Authentik account is not in an allowed group for Anvil."
    );
    err.statusCode = 403;
    err.code = "group_not_allowed";
    throw err;
  }

  const normalizedEmail = profile.email.trim().toLowerCase();
  const adminEmails = cfg.ADMIN_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const envIsAdmin = adminEmails.includes(normalizedEmail);

  // 1. Existing Authentik-linked user by (auth_provider, oidc_subject)
  const [bySubject] = await db
    .select()
    .from(users)
    .where(and(eq(users.authProvider, "authentik"), eq(users.oidcSubject, profile.sub)))
    .limit(1);
  if (bySubject) {
    const needsName = Boolean(profile.displayName && bySubject.displayName !== profile.displayName);
    const needsAdmin = envIsAdmin && !bySubject.isAdmin;
    if (needsName || needsAdmin) {
      const [updated] = await db
        .update(users)
        .set({
          displayName: needsName ? profile.displayName : bySubject.displayName,
          isAdmin: bySubject.isAdmin || envIsAdmin,
          updatedAt: new Date(),
        })
        .where(eq(users.id, bySubject.id))
        .returning();
      return updated;
    }
    return bySubject;
  }

  // 2. Link existing local account matching email
  const [byEmail] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);
  if (byEmail) {
    const [linked] = await db
      .update(users)
      .set({
        authProvider: "authentik",
        oidcSubject: profile.sub,
        displayName: byEmail.displayName || profile.displayName,
        // Whoever registered this address earlier may not have been its owner: their password and
        // open sessions end here. Administrators keep their password as a way back in.
        ...(byEmail.isAdmin
          ? {}
          : {
              passwordHash: `!oidc!${crypto.randomBytes(24).toString("hex")}`,
              sessionVersion: byEmail.sessionVersion + 1,
            }),
        isAdmin: byEmail.isAdmin || envIsAdmin,
        updatedAt: new Date(),
      })
      .where(eq(users.id, byEmail.id))
      .returning();
    if (!byEmail.isAdmin) {
      await db.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.userId, byEmail.id), isNull(apiKeys.revokedAt)));
    }
    return linked;
  }

  // 3. Auto-provision new user account + default/training/rest nutrition goals
  if (!cfg.AUTHENTIK_AUTO_REGISTER) {
    const err: AuthentikError = new Error(
      "Signing up with Authentik is turned off on this server."
    );
    err.statusCode = 403;
    err.code = "auto_register_disabled";
    throw err;
  }

  const rawBase = (profile.displayName || normalizedEmail.split("@")[0] || "athlete")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 22);
  const baseName = rawBase.length >= 3 ? rawBase : "athlete";
  let username = baseName;
  const dupCheck = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.username}) = lower(${username})`)
    .limit(1);
  if (dupCheck.length > 0) {
    username = `${baseName}_${Date.now().toString(36).slice(-4)}`.slice(0, 30);
  }

  return createUser({
    email: normalizedEmail,
    passwordHash: `!oidc!${crypto.randomBytes(24).toString("hex")}`,
    authProvider: "authentik",
    oidcSubject: profile.sub,
    displayName: profile.displayName || normalizedEmail.split("@")[0],
    username,
    isAdmin: await newAccountIsAdmin(normalizedEmail, true),
  });
}
