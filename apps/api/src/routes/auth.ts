import crypto from "node:crypto";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { LoginSchema, RegisterSchema, UpdateProfileSchema } from "@anvil/shared";
import { getDb, type Database } from "../db/client.js";
import { apiKeys, exercises, routines, users, workouts } from "../db/schema.js";
import { getConfig } from "../config.js";
import { decryptSecret, encryptSecret, hashPassword, verifyLogin, verifyPassword } from "../services/crypto.js";
import {
  discoverOidcMetadata,
  exchangeCodeForProfile,
  extractGroups,
  generatePkcePair,
  provisionOrLinkAuthentikUser,
  type AuthentikError,
} from "../services/authentik.js";
import { CODE_MINUTES, createCode, redeemCode } from "../services/email-codes.js";
import { MailError, getMailSettings, sendMail, type Message } from "../services/mail.js";
import { getAuthMethods } from "../services/auth-methods.js";
import { GOOGLE_ISSUER, googleProfile, signInWithGoogle } from "../services/google-auth.js";
import { newAccountIsAdmin } from "../services/admin-rights.js";
import { createUser } from "../services/new-user.js";
import { clientKey, forget, hit, isOver, limit, tooMany } from "../services/rate-limit.js";
import { endAllSessions, startSession } from "../services/session.js";

export async function generateUniqueUsername(
  db: Database,
  displayName: string,
  email: string
): Promise<string> {
  const rawBase = (displayName || email.split("@")[0] || "athlete")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "")
    .replace(/^[._-]+|[._-]+$/g, "")
    .slice(0, 22);
  const base = rawBase.length >= 3 ? rawBase : "athlete";
  for (let i = 0; i < 6; i++) {
    const candidate = i === 0 ? base : `${base}_${Math.random().toString(36).slice(2, 6)}`.slice(0, 30);
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.username}) = lower(${candidate})`)
      .limit(1);
    if (existing.length === 0) return candidate;
  }
  return `${base}_${Date.now().toString(36).slice(-4)}`.slice(0, 30);
}

function serializeUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    email: u.email,
    display_name: u.displayName,
    username: u.username,
    bio: u.bio,
    avatar_url: u.avatarUrl,
    is_admin: u.isAdmin,
    is_private: u.isPrivate,
    share_nutrition: u.shareNutrition,
    dashboard_layout: u.dashboardLayout ?? null,
    routine_rotation: u.routineRotation ?? null,
    gyms: u.gyms ?? null,
    default_gym: u.defaultGym ?? null,
    nutrition_target_mode: (u.nutritionTargetMode === "same" ? "same" : "split") as "same" | "split",
    nutrition_profile: u.nutritionProfile ?? null,
    auth_provider: u.authProvider,
    google_connected: u.googleSubject !== null,
    weight_unit: u.weightUnit,
    measurement_unit: u.measurementUnit,
    water_unit: u.waterUnit,
    rpe_mode: u.rpeMode,
    default_rest_seconds: u.defaultRestSeconds,
    rest_timer_sound: u.restTimerSound,
    timezone: u.timezone,
    app_mode: u.appMode,
    onboarding_done: u.onboardingDone,
    add_burned_calories: u.addBurnedCalories,
    food_region: u.foodRegion,
    sex: u.sex ?? null,
    profile_badges: u.profileBadges ?? [],
    created_at: u.createdAt.toISOString(),
    updated_at: u.updatedAt.toISOString(),
  };
}

export function resolvePublicBaseUrl(request: FastifyRequest): string {
  const cfg = getConfig();
  const configured = (cfg.PUBLIC_BASE_URL.trim() || cfg.AUTHENTIK_PUBLIC_BASE_URL.trim()).replace(/\/+$/, "");
  if (configured) return configured;
  // Forwarded headers only count when they come from a trusted proxy (TRUST_PROXY)
  return `${request.protocol}://${request.host}`;
}

function buildAuthRedirect(platform: "web" | "android", baseOrigin: string, hashParams: URLSearchParams): string {
  const frag = hashParams.toString();
  if (platform === "android") {
    return `com.anvil.app://auth/callback#${frag}`;
  }
  return `${baseOrigin}/#${frag}`;
}

function headerStr(val: string | string[] | undefined): string {
  if (!val) return "";
  return (Array.isArray(val) ? val[0] : val).trim();
}

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  /** SHA-256 of a secret that only the app or browser starting the login knows. */
  const ChallengeSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

  /**
   * What the login address carries back instead of the session itself. Another app or a leaked
   * address cannot use it, because redeeming it needs the secret behind the challenge.
   */
  const loginCode = (uid: string, challenge: string) =>
    app.jwt.sign({ kind: "login_code", uid, ch: challenge }, { expiresIn: "2m" });

  /** Sign-in pages take only small forms. */
  const SMALL = 16 * 1024;

  const CodeSchema = z.object({ ticket: z.uuid(), code: z.string().trim().regex(/^\d{6}$/, "The code has 6 digits.") });
  const wrongCode = (reply: FastifyReply) =>
    reply.code(400).send({ error: "invalid_code", message: "This code is wrong or no longer valid." });

  const deliver = async (request: FastifyRequest, message: Message) => {
    try {
      await sendMail(message);
    } catch (err) {
      request.log.error({ err }, "Email could not be sent");
      throw new MailError("The email could not be sent. Please try again later.");
    }
  };

  const createLocalUser = async (email: string, passwordHash: string, displayName: string, confirmed: boolean) =>
    createUser({
      email,
      passwordHash,
      displayName,
      username: await generateUniqueUsername(getDb(), displayName, email),
      isAdmin: await newAccountIsAdmin(email, confirmed),
    });

  app.get(
    "/providers",
    {
      schema: {
        tags: ["Auth"],
        summary: "Ways to sign in and register that are switched on",
      },
    },
    async () => {
      const cfg = getConfig();
      const m = await getAuthMethods();
      return {
        local_enabled: m.local.login,
        registration_enabled: m.local.register,
        password_reset: (await getMailSettings()).configured,
        google: { enabled: m.google.login, register: m.google.register },
        authentik: {
          enabled: m.authentik.login,
          register: m.authentik.register,
          label: cfg.AUTHENTIK_BUTTON_LABEL,
          proxy_auth: m.authentikProxy.login,
        },
      };
    }
  );

  app.get(
    "/authentik/start",
    {
      schema: {
        tags: ["Auth"],
        summary: "Start Authentik OIDC Authorization Code + PKCE login flow",
        querystring: z.object({
          platform: z.enum(["web", "android"]).default("web"),
          mode: z.enum(["login", "register"]).default("login"),
          challenge: ChallengeSchema.optional(),
        }),
      },
    },
    async (request, reply) => {
      const cfg = getConfig();
      const { authentik } = await getAuthMethods();
      if (!authentik.login) {
        return reply.code(404).send({
          error: "authentik_disabled",
          message: "Authentik OIDC is not enabled on this server.",
        });
      }

      const baseOrigin = resolvePublicBaseUrl(request);
      const redirectUri = `${baseOrigin}/api/v1/auth/authentik/callback`;
      const { codeVerifier, codeChallenge } = generatePkcePair();
      const state = app.jwt.sign(
        {
          kind: "oidc_state",
          cv: encryptSecret(codeVerifier),
          platform: request.query.platform,
          redirect_uri: redirectUri,
          base_origin: baseOrigin,
          ...(request.query.challenge ? { ch: request.query.challenge } : {}),
        },
        // Signing up may include waiting for a confirmation email
        { expiresIn: request.query.mode === "register" ? "30m" : "10m" }
      );

      const meta = await discoverOidcMetadata(cfg.AUTHENTIK_ISSUER_URL);
      const authUrl = new URL(meta.authorization_endpoint);
      authUrl.searchParams.set("response_type", "code");
      authUrl.searchParams.set("client_id", cfg.AUTHENTIK_CLIENT_ID.trim());
      authUrl.searchParams.set("redirect_uri", redirectUri);
      authUrl.searchParams.set("scope", cfg.AUTHENTIK_SCOPES.trim() || "openid profile email groups");
      authUrl.searchParams.set("state", state);
      authUrl.searchParams.set("code_challenge", codeChallenge);
      authUrl.searchParams.set("code_challenge_method", "S256");

      // Sign-up page of Authentik first, then on to the login that brings the person back here.
      // Authentik only follows `next` when it is a path on its own address.
      if (request.query.mode === "register" && authentik.register && authentik.registerUrl) {
        const enroll = new URL(authentik.registerUrl);
        if (enroll.origin === authUrl.origin) enroll.searchParams.set("next", authUrl.pathname + authUrl.search);
        return reply.redirect(enroll.toString());
      }
      return reply.redirect(authUrl.toString());
    }
  );

  app.get(
    "/authentik/callback",
    {
      schema: {
        tags: ["Auth"],
        summary: "Authentik OIDC callback endpoint (redirects back to Web or Android deep link)",
        querystring: z.object({
          code: z.string().optional(),
          state: z.string().optional(),
          error: z.string().optional(),
          error_description: z.string().optional(),
        }),
      },
    },
    async (request, reply) => {
      const cfg = getConfig();
      const fallbackBase = resolvePublicBaseUrl(request);
      let platform: "web" | "android" = "web";
      let baseOrigin = fallbackBase;

      const failRedirect = (msg: string) =>
        reply.redirect(buildAuthRedirect(platform, baseOrigin, new URLSearchParams({ auth_error: msg })));

      const { authentik } = await getAuthMethods();
      if (!authentik.login) {
        return failRedirect("Authentik OIDC is not enabled on this server.");
      }

      if (!request.query.state) {
        return failRedirect("Missing OAuth state parameter.");
      }

      let statePayload: {
        kind?: string;
        cv?: string;
        platform?: "web" | "android";
        redirect_uri?: string;
        base_origin?: string;
        ch?: string;
      };
      try {
        statePayload = app.jwt.verify<typeof statePayload>(request.query.state);
        if (statePayload.kind !== "oidc_state" || !statePayload.cv || !statePayload.redirect_uri) {
          throw new Error("Invalid state payload");
        }
        platform = statePayload.platform === "android" ? "android" : "web";
        if (statePayload.base_origin) baseOrigin = statePayload.base_origin;
      } catch {
        return failRedirect("Login session expired or state was invalid. Please try again.");
      }

      if (request.query.error) {
        return failRedirect(request.query.error_description || request.query.error);
      }

      if (!request.query.code) {
        return failRedirect("Authentik did not return an authorization code.");
      }

      try {
        const codeVerifier = decryptSecret(statePayload.cv);
        const profile = await exchangeCodeForProfile({
          cfg,
          code: request.query.code,
          codeVerifier,
          redirectUri: statePayload.redirect_uri,
        });
        const user = await provisionOrLinkAuthentikUser(getDb(), profile, {
          ...cfg,
          AUTHENTIK_AUTO_REGISTER: authentik.register,
        });
        // Apps from before 0.51.0 send no challenge and still expect the token itself
        const result: Record<string, string> = statePayload.ch
          ? { auth_code: loginCode(user.id, statePayload.ch) }
          : { auth_token: startSession(app, reply, user, platform === "web") };
        return reply.redirect(buildAuthRedirect(platform, baseOrigin, new URLSearchParams(result)));
      } catch (err) {
        const e = err as AuthentikError;
        return failRedirect(e?.message || "Authentik sign-in failed.");
      }
    }
  );

  app.post(
    "/authentik/proxy",
    {
      schema: {
        tags: ["Auth"],
        summary: "Authenticate via Authentik forward-auth proxy headers (opt-in)",
      },
    },
    async (request, reply) => {
      const cfg = getConfig();
      const { authentikProxy } = await getAuthMethods();
      if (!authentikProxy.login) {
        return reply.code(404).send({
          error: "proxy_auth_disabled",
          message: "Authentik forward-auth header login is disabled.",
        });
      }

      const email = headerStr(request.headers["x-authentik-email"]);
      const sub = headerStr(request.headers["x-authentik-uid"]) || email;
      const username = headerStr(request.headers["x-authentik-username"]);
      const displayName = headerStr(request.headers["x-authentik-name"]) || username || email.split("@")[0];
      const groups = extractGroups(request.headers["x-authentik-groups"]);

      if (!email || !sub) {
        return reply.code(401).send({
          error: "missing_proxy_headers",
          message: "Missing X-authentik-email / X-authentik-uid headers.",
        });
      }

      try {
        const user = await provisionOrLinkAuthentikUser(
          getDb(),
          { sub, email: email.toLowerCase(), displayName: displayName || "Athlete", groups },
          { ...cfg, AUTHENTIK_AUTO_REGISTER: authentikProxy.register }
        );
        const token = startSession(app, reply, user);
        return reply.send({ token, user: serializeUser(user) });
      } catch (err) {
        const e = err as AuthentikError;
        return reply.code(e.statusCode ?? 403).send({
          error: e.code ?? "proxy_auth_failed",
          message: e.message,
        });
      }
    }
  );

  // --- Google -------------------------------------------------------------

  /** Ties a Google login to the browser it was started in. */
  const OAUTH_COOKIE = "anvil_oauth";
  const OAUTH_COOKIE_PATH = "/api/v1/auth/google";
  const PlatformSchema = z.enum(["web", "android"]).default("web");

  /** A signed token made by this server for one purpose; null when it is wrong or too old. */
  function readTicket<T extends object>(token: string | undefined, kind: string): T | null {
    try {
      const payload = app.jwt.verify<T & { kind?: string }>(token ?? "");
      return payload.kind === kind ? payload : null;
    } catch {
      return null;
    }
  }

  app.get(
    "/google/start",
    {
      schema: {
        tags: ["Auth"],
        summary: "Start signing in with Google, or connecting it to an account when `link` is given",
        querystring: z.object({
          platform: PlatformSchema,
          link: z.string().max(2000).optional(),
          challenge: ChallengeSchema.optional(),
        }),
      },
    },
    async (request, reply) => {
      const { google } = await getAuthMethods();
      const baseOrigin = resolvePublicBaseUrl(request);
      const { platform, link } = request.query;
      const fail = (message: string) =>
        reply.redirect(buildAuthRedirect(platform, baseOrigin, new URLSearchParams({ [link ? "link_error" : "auth_error"]: message })));
      if (!google.login) return fail("Signing in with Google is not turned on for this server.");
      const linkFor = link ? readTicket<{ uid: string }>(link, "google_link_start") : null;
      if (link && !linkFor) return fail("That took too long. Please try connecting Google again.");
      if (!link && !request.query.challenge) return fail("Please update the app to sign in with Google.");

      let meta;
      try {
        meta = await discoverOidcMetadata(GOOGLE_ISSUER, "Google");
      } catch (err) {
        request.log.error(err, "google discovery failed");
        return fail("Google could not be reached. Please try again.");
      }
      const redirectUri = `${baseOrigin}${OAUTH_COOKIE_PATH}/callback`;
      const { codeVerifier, codeChallenge } = generatePkcePair();
      const nonce = crypto.randomBytes(24).toString("base64url");
      const state = app.jwt.sign(
        {
          kind: "google_state",
          cv: encryptSecret(codeVerifier),
          nonce,
          platform,
          redirect_uri: redirectUri,
          base_origin: baseOrigin,
          ...(linkFor ? { uid: linkFor.uid } : { ch: request.query.challenge }),
        },
        { expiresIn: "10m" }
      );
      reply.setCookie(OAUTH_COOKIE, nonce, {
        path: OAUTH_COOKIE_PATH,
        httpOnly: true,
        sameSite: "lax",
        secure: baseOrigin.startsWith("https:"),
        maxAge: 600,
      });
      const url = new URL(meta.authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: google.clientId,
        redirect_uri: redirectUri,
        scope: "openid email profile",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "select_account",
      }).toString();
      return reply.redirect(url.toString());
    }
  );

  app.get(
    "/google/callback",
    {
      schema: {
        tags: ["Auth"],
        summary: "Google sends people back here",
        querystring: z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() }),
      },
    },
    async (request, reply) => {
      const state = readTicket<{
        cv: string;
        nonce: string;
        platform: "web" | "android";
        redirect_uri: string;
        base_origin: string;
        uid?: string;
        ch: string;
      }>(request.query.state, "google_state");
      const back = (params: Record<string, string>) =>
        reply.redirect(
          buildAuthRedirect(state?.platform ?? "web", state?.base_origin ?? resolvePublicBaseUrl(request), new URLSearchParams(params))
        );
      const fail = (message: string) => back({ [state?.uid ? "link_error" : "auth_error"]: message });

      const cookie = request.cookies?.[OAUTH_COOKIE];
      reply.clearCookie(OAUTH_COOKIE, { path: OAUTH_COOKIE_PATH });
      if (!state || cookie !== state.nonce) return fail("The Google sign-in expired. Please try again.");
      if (request.query.error || !request.query.code) return fail("The Google sign-in was cancelled.");
      const { google } = await getAuthMethods();
      if (!google.login) return fail("Signing in with Google is not turned on for this server.");

      try {
        const profile = await googleProfile(google, request.query.code, decryptSecret(state.cv), state.redirect_uri);
        if (state.uid) {
          // Not connected yet: the app does that, signed in as the same person who started it
          return back({
            link_token: app.jwt.sign({ kind: "google_link", uid: state.uid, google_sub: profile.sub }, { expiresIn: "10m" }),
          });
        }
        const user = await signInWithGoogle(profile, {
          canRegister: google.register,
          username: (name, email) => generateUniqueUsername(getDb(), name, email),
        });
        return back({ auth_code: loginCode(user.id, state.ch) });
      } catch (err) {
        const known = (err as AuthentikError).code && !(err as AuthentikError).code!.startsWith("oidc_");
        if (!known) request.log.error(err, "google sign-in failed");
        return fail(known ? (err as Error).message : "Signing in with Google didn't work. Please try again.");
      }
    }
  );

  app.post(
    "/exchange",
    {
      bodyLimit: SMALL,
      preHandler: [limit("exchange", 30, 10)],
      schema: {
        tags: ["Auth"],
        summary: "Turn the code from a finished Google or Authentik login into a session",
        body: z.object({ code: z.string().max(2000), verifier: z.string().min(43).max(128) }),
      },
    },
    async (request, reply) => {
      const ticket = readTicket<{ uid: string; ch: string }>(request.body.code, "login_code");
      const proof = crypto.createHash("sha256").update(request.body.verifier).digest("base64url");
      const [user] =
        ticket && ticket.ch === proof
          ? await getDb().select().from(users).where(eq(users.id, ticket.uid)).limit(1)
          : [];
      if (!user) return reply.code(401).send({ error: "invalid_code", message: "The sign-in expired. Please try again." });
      return reply.send({ token: startSession(app, reply, user), user: serializeUser(user) });
    }
  );

  app.post(
    "/password",
    {
      bodyLimit: SMALL,
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("password", 10, 15)],
      schema: {
        tags: ["Auth"],
        summary: "Change the password and sign out every other device",
        security: [{ bearerAuth: [] }],
        body: z.object({ current_password: z.string().max(128), new_password: RegisterSchema.shape.password }),
      },
    },
    async (request, reply) => {
      const [user] = await getDb().select().from(users).where(eq(users.id, request.auth.userId)).limit(1);
      if (!(await verifyPassword(request.body.current_password, user.passwordHash))) {
        return reply.code(403).send({ error: "invalid_password", message: "Your current password is not correct." });
      }
      const updated = await endAllSessions(user.id, { passwordHash: await hashPassword(request.body.new_password) });
      return reply.send({ token: startSession(app, reply, updated), user: serializeUser(updated) });
    }
  );

  app.post(
    "/sign-out-everywhere",
    {
      bodyLimit: SMALL,
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("sign-out", 10, 15)],
      schema: {
        tags: ["Auth"],
        summary: "Sign out every device except this one",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const user = await endAllSessions(request.auth.userId);
      return reply.send({ token: startSession(app, reply, user), user: serializeUser(user) });
    }
  );

  app.post(
    "/google/link/start",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Auth"],
        summary: "Get the address that starts connecting Google to the signed-in account",
        security: [{ bearerAuth: [] }],
        body: z.object({ platform: PlatformSchema }),
      },
    },
    async (request) => {
      const link = app.jwt.sign({ kind: "google_link_start", uid: request.auth.userId }, { expiresIn: "5m" });
      return { path: `/api/v1/auth/google/start?${new URLSearchParams({ platform: request.body.platform, link })}` };
    }
  );

  app.post(
    "/google/link",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Auth"],
        summary: "Connect the Google account from a finished Google login to the signed-in account",
        security: [{ bearerAuth: [] }],
        body: z.object({ token: z.string().max(2000) }),
      },
    },
    async (request, reply) => {
      const ticket = readTicket<{ uid: string; google_sub: string }>(request.body.token, "google_link");
      // Only the person who started it may finish it, or someone could slip their Google account into yours
      if (!ticket || ticket.uid !== request.auth.userId) {
        return reply.code(400).send({ error: "invalid_link", message: "Please try connecting Google again." });
      }
      const db = getDb();
      const [owner] = await db.select({ id: users.id }).from(users).where(eq(users.googleSubject, ticket.google_sub)).limit(1);
      if (owner && owner.id !== ticket.uid) {
        return reply.code(409).send({ error: "google_in_use", message: "This Google account is connected to another Anvil account." });
      }
      const [user] = await db
        .update(users)
        .set({ googleSubject: ticket.google_sub, updatedAt: new Date() })
        .where(eq(users.id, ticket.uid))
        .returning();
      return reply.send({ user: serializeUser(user) });
    }
  );

  app.delete(
    "/google/link",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Auth"],
        summary: "Disconnect Google from the signed-in account",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [user] = await db
        .update(users)
        .set({ googleSubject: null, updatedAt: new Date() })
        .where(and(eq(users.id, request.auth.userId), ne(users.authProvider, "google")))
        .returning();
      if (!user) {
        return reply.code(409).send({ error: "only_way_in", message: "Google is the only way into this account, so it has to stay connected." });
      }
      return reply.send({ user: serializeUser(user) });
    }
  );

  app.post(
    "/register",
    {
      bodyLimit: SMALL,
      preHandler: [limit("register", 20, 60)],
      schema: {
        tags: ["Auth"],
        summary: "Register a new user account",
        body: RegisterSchema,
      },
    },
    async (request, reply) => {
      if (!(await getAuthMethods()).local.register) {
        return reply.code(403).send({
          error: "registration_disabled",
          message: "New user registration is disabled on this server.",
        });
      }

      const db = getDb();
      const normalizedEmail = request.body.email.trim().toLowerCase();
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      const passwordHash = await hashPassword(request.body.password);
      const displayName = request.body.display_name.trim();

      if ((await getMailSettings()).confirmSignUps) {
        const wait = hit(`mail:${normalizedEmail}`, 5, 60);
        if (wait) return tooMany(reply, wait);
        // Same answer either way, so nobody can find out who has an account here
        const { ticket, code } = await createCode("sign_up", normalizedEmail, { passwordHash, displayName });
        await deliver(
          request,
          existing.length > 0
            ? {
                to: normalizedEmail,
                subject: "You already have an Anvil account",
                text: "Someone, probably you, tried to create an Anvil account with this address, but there already is one. Sign in instead, or use \"Forgot password?\" on the sign-in page.\n\nIf this wasn't you, you can ignore this email.",
              }
            : {
                to: normalizedEmail,
                subject: `${code} is your Anvil code`,
                text: `Your code to finish creating your Anvil account:\n\n${code}\n\nIt works for ${CODE_MINUTES} minutes. If you didn't ask for this, ignore this email. Never give the code to anyone.`,
              }
        );
        return reply.code(202).send({ confirm: { ticket, email: normalizedEmail } });
      }

      if (existing.length > 0) {
        return reply.code(409).send({
          error: "email_taken",
          message: "An account with this email already exists.",
        });
      }
      const user = await createLocalUser(normalizedEmail, passwordHash, displayName, false);
      return reply.code(201).send({ token: startSession(app, reply, user), user: serializeUser(user) });
    }
  );

  app.post(
    "/register/confirm",
    {
      bodyLimit: SMALL,
      preHandler: [limit("code", 30, 15)],
      schema: {
        tags: ["Auth"],
        summary: "Create the account after entering the code from the email",
        body: CodeSchema,
      },
    },
    async (request, reply) => {
      if (!(await getAuthMethods()).local.register) {
        return reply.code(403).send({
          error: "registration_disabled",
          message: "New user registration is disabled on this server.",
        });
      }
      const row = await redeemCode("sign_up", request.body.ticket, request.body.code);
      if (!row?.payload) return wrongCode(reply);
      const [taken] = await getDb().select({ id: users.id }).from(users).where(eq(users.email, row.email)).limit(1);
      if (taken) return wrongCode(reply);
      const user = await createLocalUser(row.email, row.payload.passwordHash, row.payload.displayName, true);
      return reply.code(201).send({ token: startSession(app, reply, user), user: serializeUser(user) });
    }
  );

  app.post(
    "/password/forgot",
    {
      bodyLimit: SMALL,
      preHandler: [limit("forgot", 10, 60)],
      schema: {
        tags: ["Auth"],
        summary: "Send a code to choose a new password. The answer never says whether the account exists.",
        body: z.object({ email: LoginSchema.shape.email }),
      },
    },
    async (request, reply) => {
      if (!(await getMailSettings()).configured) {
        return reply.code(503).send({
          error: "mail_not_configured",
          message: "This server can't send emails. Please ask its administrator for help.",
        });
      }
      const email = request.body.email.trim().toLowerCase();
      const wait = hit(`mail:${email}`, 5, 60);
      if (wait) return tooMany(reply, wait);
      const { ticket, code } = await createCode("password_reset", email);
      const [user] = await getDb().select().from(users).where(eq(users.email, email)).limit(1);
      if (user) {
        const provider = user.authProvider === "google" ? "Google" : "Authentik";
        // Not awaited: the time an email takes would give away that the account exists
        void deliver(
          request,
          user.passwordHash.startsWith("$2")
            ? {
                to: email,
                subject: `${code} is your Anvil code`,
                text: `Your code to choose a new Anvil password:\n\n${code}\n\nIt works for ${CODE_MINUTES} minutes. If you didn't ask for this, ignore this email and your password stays the same. Never give the code to anyone.`,
              }
            : {
                to: email,
                subject: "How you sign in to Anvil",
                text: `You asked for a new password, but your Anvil account has none: you sign in with ${provider}. Choose that on the sign-in page.\n\nIf this wasn't you, you can ignore this email.`,
              }
        ).catch(() => {});
      }
      return reply.code(202).send({ ticket });
    }
  );

  app.post(
    "/password/reset",
    {
      bodyLimit: SMALL,
      preHandler: [limit("code", 30, 15)],
      schema: {
        tags: ["Auth"],
        summary: "Choose a new password with the code from the email. Ends every session and API key.",
        body: CodeSchema.extend({ new_password: RegisterSchema.shape.password }),
      },
    },
    async (request, reply) => {
      const row = await redeemCode("password_reset", request.body.ticket, request.body.code);
      if (!row) return wrongCode(reply);
      const db = getDb();
      const [user] = await db.select().from(users).where(eq(users.email, row.email)).limit(1);
      if (!user?.passwordHash.startsWith("$2")) return wrongCode(reply);
      await endAllSessions(user.id, { passwordHash: await hashPassword(request.body.new_password) });
      await db.update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.userId, user.id), isNull(apiKeys.revokedAt)));
      forget(`login-failed:${clientKey(request)}:${row.email}`, `login-failed:${row.email}`);
      return reply.send({ ok: true });
    }
  );

  app.post(
    "/login",
    {
      bodyLimit: SMALL,
      preHandler: [limit("login", 60, 15)],
      schema: {
        tags: ["Auth"],
        summary: "Sign in with email and password",
        body: LoginSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const normalizedEmail = request.body.email.trim().toLowerCase();
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      // Guessing is slowed down per address and, for attackers with many addresses, per account
      const here = `login-failed:${clientKey(request)}:${normalizedEmail}`;
      const anywhere = `login-failed:${normalizedEmail}`;
      const wait = isOver(here, 10) || isOver(anywhere, 100);
      if (wait) return tooMany(reply, wait);

      if (!(await verifyLogin(request.body.password, user?.passwordHash))) {
        hit(here, 10, 15);
        hit(anywhere, 100, 60);
        return reply.code(401).send({
          error: "invalid_credentials",
          message: "Invalid email or password.",
        });
      }
      // Administrators can always use their password, so nobody can lock themselves out of the server
      if (!user.isAdmin && !(await getAuthMethods()).local.login) {
        return reply.code(403).send({
          error: "password_login_disabled",
          message: "Signing in with a password is turned off on this server.",
        });
      }

      const token = startSession(app, reply, user);

      return reply.send({
        token,
        user: serializeUser(user),
      });
    }
  );

  app.post(
    "/logout",
    {
      schema: {
        tags: ["Auth"],
        summary: "Log out and clear session cookie",
      },
    },
    async (_request, reply) => {
      reply.clearCookie("anvil_token", { path: "/" });
      return reply.send({ ok: true });
    }
  );

  app.get(
    "/me",
    {
      preHandler: [app.authenticate()],
      schema: {
        tags: ["Auth"],
        summary: "Get current authenticated user profile",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, request.auth.userId))
        .limit(1);
      if (!user) {
        return reply.code(404).send({ error: "not_found", message: "User not found." });
      }
      return reply.send({
        user: serializeUser(user),
        auth_type: request.auth.authType,
        scopes: request.auth.scopes,
      });
    }
  );

  app.delete(
    "/me",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("password", 10, 15)],
      schema: {
        tags: ["Auth"],
        summary: "Permanently delete the current account and all of its data",
        description:
          "Required by app-store policy. Removes the profile, workouts, routines, custom exercises, nutrition logs, body metrics, social data and API keys. Local accounts must confirm with their password.",
        security: [{ bearerAuth: [] }],
        body: z.object({
          confirm: z.literal("DELETE"),
          password: z.string().optional(),
        }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [user] = await db.select().from(users).where(eq(users.id, request.auth.userId)).limit(1);
      if (!user) {
        return reply.code(404).send({ error: "not_found", message: "User not found." });
      }

      if (user.authProvider === "local") {
        const ok = request.body.password
          ? await verifyPassword(request.body.password, user.passwordHash)
          : false;
        if (!ok) {
          return reply.code(403).send({
            error: "invalid_password",
            message: "Password is required to delete this account.",
          });
        }
      }

      if (user.isAdmin) {
        const [{ cnt: otherAdmins }] = await db
          .select({ cnt: sql<number>`count(*)::int` })
          .from(users)
          .where(and(eq(users.isAdmin, true), ne(users.id, user.id)));
        const [{ cnt: totalUsers }] = await db.select({ cnt: sql<number>`count(*)::int` }).from(users);
        if (otherAdmins === 0 && totalUsers > 1) {
          return reply.code(409).send({
            error: "last_admin",
            message: "Promote another administrator before deleting the last admin account.",
          });
        }
      }

      // Order matters: workout/routine rows reference exercises with RESTRICT,
      // so they must go before the user's custom exercises and the user row.
      await db.transaction(async (tx) => {
        await tx.delete(workouts).where(eq(workouts.userId, user.id));
        await tx.delete(routines).where(eq(routines.userId, user.id));
        await tx.delete(exercises).where(eq(exercises.userId, user.id));
        await tx.delete(users).where(eq(users.id, user.id));
      });

      return reply.send({ ok: true });
    }
  );

  app.patch(
    "/me",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Auth"],
        summary: "Update current user profile and unit preferences",
        security: [{ bearerAuth: [] }],
        body: UpdateProfileSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const body = request.body;
      const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
      if (body.display_name !== undefined) updates.displayName = body.display_name.trim();
      if (body.username !== undefined) {
        const cleanUsername = body.username.trim().toLowerCase();
        const dup = await db
          .select({ id: users.id })
          .from(users)
          .where(
            and(
              ne(users.id, request.auth.userId),
              sql`lower(${users.username}) = lower(${cleanUsername})`
            )
          )
          .limit(1);
        if (dup.length > 0) {
          return reply.code(409).send({
            error: "username_taken",
            message: "That username is already taken.",
          });
        }
        updates.username = cleanUsername;
      }
      if (body.bio !== undefined) updates.bio = body.bio ? body.bio.trim() : null;
      if (body.avatar_url !== undefined) updates.avatarUrl = body.avatar_url || null;
      if (body.is_private !== undefined) updates.isPrivate = body.is_private;
      if (body.share_nutrition !== undefined) updates.shareNutrition = body.share_nutrition;
      if (body.dashboard_layout !== undefined) updates.dashboardLayout = body.dashboard_layout;
      if (body.routine_rotation !== undefined) updates.routineRotation = body.routine_rotation;
      if (body.gyms !== undefined) updates.gyms = body.gyms;
      if (body.default_gym !== undefined) updates.defaultGym = body.default_gym;
      if (body.nutrition_target_mode !== undefined) updates.nutritionTargetMode = body.nutrition_target_mode;
      if (body.nutrition_profile !== undefined) updates.nutritionProfile = body.nutrition_profile;
      if (body.weight_unit !== undefined) updates.weightUnit = body.weight_unit;
      if (body.measurement_unit !== undefined) updates.measurementUnit = body.measurement_unit;
      if (body.water_unit !== undefined) updates.waterUnit = body.water_unit;
      if (body.rpe_mode !== undefined) updates.rpeMode = body.rpe_mode;
      if (body.default_rest_seconds !== undefined) updates.defaultRestSeconds = body.default_rest_seconds;
      if (body.rest_timer_sound !== undefined) updates.restTimerSound = body.rest_timer_sound;
      if (body.timezone !== undefined) updates.timezone = body.timezone;
      if (body.app_mode !== undefined) updates.appMode = body.app_mode;
      if (body.onboarding_done !== undefined) updates.onboardingDone = body.onboarding_done;
      if (body.add_burned_calories !== undefined) updates.addBurnedCalories = body.add_burned_calories;
      if (body.food_region !== undefined) updates.foodRegion = body.food_region;
      if (body.sex !== undefined) updates.sex = body.sex;
      if (body.profile_badges !== undefined) updates.profileBadges = [...new Set(body.profile_badges)];

      const [updated] = await db
        .update(users)
        .set(updates)
        .where(eq(users.id, request.auth.userId))
        .returning();

      if (!updated) {
        return reply.code(404).send({ error: "not_found", message: "User not found." });
      }
      return reply.send({ user: serializeUser(updated) });
    }
  );
};
