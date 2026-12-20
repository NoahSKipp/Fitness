import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { eq } from "drizzle-orm";
import { LoginSchema, RegisterSchema, UpdateProfileSchema } from "@ironspark/shared";
import { getDb } from "../db/client.js";
import { nutritionGoals, users } from "../db/schema.js";
import { getConfig } from "../config.js";
import { hashPassword, verifyPassword } from "../services/crypto.js";

function serializeUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    email: u.email,
    display_name: u.displayName,
    weight_unit: u.weightUnit,
    measurement_unit: u.measurementUnit,
    water_unit: u.waterUnit,
    rpe_mode: u.rpeMode,
    default_rest_seconds: u.defaultRestSeconds,
    rest_timer_sound: u.restTimerSound,
    timezone: u.timezone,
    created_at: u.createdAt.toISOString(),
    updated_at: u.updatedAt.toISOString(),
  };
}

export const authRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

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
      const user = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(users)
          .values({
            email: normalizedEmail,
            passwordHash,
            displayName: request.body.display_name.trim(),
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
      reply.setCookie("ironspark_token", token, {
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
      reply.setCookie("ironspark_token", token, {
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
      reply.clearCookie("ironspark_token", { path: "/" });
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
      if (body.weight_unit !== undefined) updates.weightUnit = body.weight_unit;
      if (body.measurement_unit !== undefined) updates.measurementUnit = body.measurement_unit;
      if (body.water_unit !== undefined) updates.waterUnit = body.water_unit;
      if (body.rpe_mode !== undefined) updates.rpeMode = body.rpe_mode;
      if (body.default_rest_seconds !== undefined) updates.defaultRestSeconds = body.default_rest_seconds;
      if (body.rest_timer_sound !== undefined) updates.restTimerSound = body.rest_timer_sound;
      if (body.timezone !== undefined) updates.timezone = body.timezone;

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
