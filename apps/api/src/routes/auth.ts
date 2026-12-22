import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { LoginSchema, RegisterSchema, UpdateProfileSchema } from "@anvil/shared";
import { getDb, type Database } from "../db/client.js";
import { exercises, nutritionGoals, routines, users, workouts } from "../db/schema.js";
import { getConfig } from "../config.js";
import { decryptSecret, encryptSecret, hashPassword, verifyPassword } from "../services/crypto.js";
import {
  discoverOidcMetadata,
  exchangeCodeForProfile,
  extractGroups,
  generatePkcePair,
  isAuthentikConfigured,
  provisionOrLinkAuthentikUser,
  type AuthentikError,
} from "../services/authentik.js";

export function isEmailInAdminList(email: string): boolean {
  const list = getConfig()
    .ADMIN_EMAILS.split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.trim().toLowerCase());
}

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

function resolvePublicBaseUrl(request: FastifyRequest): string {
  const configured = getConfig().AUTHENTIK_PUBLIC_BASE_URL.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const protoHeader = request.headers["x-forwarded-proto"];
  const hostHeader = request.headers["x-forwarded-host"] ?? request.headers.host ?? "localhost:3000";
  const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)?.split(",")[0]?.trim() || request.protocol || "http";
  const host = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)?.split(",")[0]?.trim();
  return `${proto}://${host}`;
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

  app.get(
    "/providers",
    {
      schema: {
        tags: ["Auth"],
        summary: "List enabled authentication providers (local + Authentik OIDC/proxy)",
      },
    },
    async () => {
      const cfg = getConfig();
      return {
        local_enabled: true,
        registration_enabled: cfg.ALLOW_REGISTRATION,
        authentik: {
          enabled: isAuthentikConfigured(cfg),
          label: cfg.AUTHENTIK_BUTTON_LABEL,
          proxy_auth: cfg.AUTHENTIK_TRUST_PROXY_HEADERS,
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
        }),
      },
    },
    async (request, reply) => {
      const cfg = getConfig();
      if (!isAuthentikConfigured(cfg)) {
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
        },
        { expiresIn: "10m" }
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

      if (!isAuthentikConfigured(cfg)) {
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
        const user = await provisionOrLinkAuthentikUser(getDb(), profile, cfg);
        const token = app.jwt.sign({ sub: user.id, email: user.email }, { expiresIn: "30d" });

        if (platform === "web") {
          reply.setCookie("anvil_token", token, {
            path: "/",
            httpOnly: true,
            sameSite: "lax",
            maxAge: 60 * 60 * 24 * 30,
          });
        }

        return reply.redirect(
          buildAuthRedirect(platform, baseOrigin, new URLSearchParams({ auth_token: token }))
        );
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
      if (!cfg.AUTHENTIK_TRUST_PROXY_HEADERS) {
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
          cfg
        );
        const token = app.jwt.sign({ sub: user.id, email: user.email }, { expiresIn: "30d" });
        reply.setCookie("anvil_token", token, {
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          maxAge: 60 * 60 * 24 * 30,
        });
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

  app.post(
    "/register",
    {
      schema: {
        tags: ["Auth"],
        summary: "Register a new user account",
        body: RegisterSchema,
      },
    },
    async (request, reply) => {
      if (!getConfig().ALLOW_REGISTRATION) {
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

      if (existing.length > 0) {
        return reply.code(409).send({
          error: "email_taken",
          message: "An account with this email already exists.",
        });
      }

      const passwordHash = await hashPassword(request.body.password);
      const [{ cnt: userCount }] = await db
        .select({ cnt: sql<number>`count(*)::int` })
        .from(users);
      const isAdmin = userCount === 0 || isEmailInAdminList(normalizedEmail);
      const username = await generateUniqueUsername(db, request.body.display_name.trim(), normalizedEmail);
      const user = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(users)
          .values({
            email: normalizedEmail,
            passwordHash,
            displayName: request.body.display_name.trim(),
            username,
            isAdmin,
          })
          .returning();

        // Seed default, training, and rest nutrition targets
        await tx.insert(nutritionGoals).values([
          {
            userId: created.id,
            dayType: "default",
            caloriesKcal: 2200,
            proteinG: 165,
            carbsG: 220,
            fatG: 73,
            fiberG: 30,
            sugarG: 50,
            sodiumMg: 2300,
            waterMl: 3000,
          },
          {
            userId: created.id,
            dayType: "training",
            caloriesKcal: 2500,
            proteinG: 175,
            carbsG: 280,
            fatG: 75,
            fiberG: 35,
            sugarG: 60,
            sodiumMg: 2500,
            waterMl: 3500,
          },
          {
            userId: created.id,
            dayType: "rest",
            caloriesKcal: 2000,
            proteinG: 165,
            carbsG: 170,
            fatG: 72,
            fiberG: 30,
            sugarG: 45,
            sodiumMg: 2200,
            waterMl: 2800,
          },
        ]);

        return created;
      });

      const token = app.jwt.sign({ sub: user.id, email: user.email }, { expiresIn: "30d" });
      reply.setCookie("anvil_token", token, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 30,
      });

      return reply.code(201).send({
        token,
        user: serializeUser(user),
      });
    }
  );

  app.post(
    "/login",
    {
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

      if (!user || !(await verifyPassword(request.body.password, user.passwordHash))) {
        return reply.code(401).send({
          error: "invalid_credentials",
          message: "Invalid email or password.",
        });
      }

      const token = app.jwt.sign({ sub: user.id, email: user.email }, { expiresIn: "30d" });
      reply.setCookie("anvil_token", token, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        maxAge: 60 * 60 * 24 * 30,
      });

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
      preHandler: [app.authenticate([], { jwtOnly: true })],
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
