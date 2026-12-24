import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";
import { UpdateAiSettingsSchema } from "@anvil/shared";
import { requireAdmin } from "./admin-foods.js";
import { limit } from "../services/rate-limit.js";
import { getDb } from "../db/client.js";
import {
  diagnoseHevy,
  getHevySettings,
  maskKey,
  saveHevySettings,
  testHevyKey,
  type HevyCrosspostError,
} from "../services/hevy-crosspost.js";
import { serverSettings, userAiSettings, users, workouts } from "../db/schema.js";
import { decryptSecret, encryptSecret, maskSecret } from "../services/crypto.js";
import {
  KNOWN_AI_HOSTS,
  getServerAiSetting,
  mayUsePersonalAi,
  personalAiAllowed,
  personalAiUrl,
  resolveServerAiConfigFromSources,
  resolveUserAiConfig,
  setPersonalAiAllowed,
  type StoredServerAiConfig,
} from "../services/ai-meal-parser.js";

function maskEncrypted(encrypted: string | null | undefined): string | null {
  if (!encrypted) return null;
  try {
    return maskSecret(decryptSecret(encrypted));
  } catch {
    return "••••••";
  }
}

async function buildAiSettingsPayload(userId: string) {
  const db = getDb();
  const [userRow] = await db
    .select({ isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const isAdmin = Boolean(userRow?.isAdmin);

  const [row] = await db
    .select()
    .from(userAiSettings)
    .where(eq(userAiSettings.userId, userId))
    .limit(1);

  const serverStored = await getServerAiSetting(db);
  const serverResolved = resolveServerAiConfigFromSources(serverStored);
  const resolved = await resolveUserAiConfig(db, userId);

  const hasPersonalOverride = Boolean(
    row && (row.apiKeyEncrypted || (row.provider === "ollama" && row.baseUrl?.trim()))
  );

  return {
    is_admin: isAdmin,
    personal_allowed: await personalAiAllowed(db),
    has_personal_override: hasPersonalOverride,
    provider: row?.provider ?? serverResolved.provider,
    base_url: row?.baseUrl ?? null,
    model: row?.model ?? null,
    has_api_key: Boolean(row?.apiKeyEncrypted),
    api_key_preview: maskEncrypted(row?.apiKeyEncrypted),
    env_fallback_configured: serverResolved.serverSource === "env",
    server_configured: serverResolved.configured,
    server_source: serverResolved.serverSource,
    server_provider: serverResolved.provider,
    server_model: serverResolved.model,
    server_base_url: isAdmin ? serverStored?.baseUrl ?? null : null,
    server_api_key_preview: isAdmin ? maskEncrypted(serverStored?.apiKeyEncrypted) : null,
    effective_provider: resolved.provider,
    effective_model: resolved.model,
    effective_configured: resolved.configured,
    effective_source: resolved.source,
    updated_at: row?.updatedAt.toISOString() ?? serverStored?.updatedAt ?? null,
  };
}

const UpdateHevySettingsSchema = z.object({
  enabled: z.boolean().optional(),
  api_key: z.string().trim().min(10).max(200).optional(),
  clear_api_key: z.boolean().optional(),
});

async function hevyPayload(userId: string) {
  const db = getDb();
  const s = await getHevySettings(db, userId);
  const [last] = await db
    .select({
      title: workouts.title,
      status: workouts.hevySyncStatus,
      error: workouts.hevySyncError,
      at: workouts.hevySyncedAt,
      updatedAt: workouts.updatedAt,
    })
    .from(workouts)
    .where(and(eq(workouts.userId, userId), isNotNull(workouts.hevySyncStatus)))
    .orderBy(desc(workouts.updatedAt))
    .limit(1);
  return {
    enabled: s.enabled && !!s.apiKey,
    has_key: !!s.apiKey,
    key_preview: maskKey(s.apiKey),
    last_sync: last
      ? { workout: last.title, status: last.status, error: last.error, at: (last.at ?? last.updatedAt).toISOString() }
      : null,
  };
}

export const settingsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/hevy",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: { tags: ["Settings"], summary: "Hevy crosspost settings (the key is never returned)", security: [{ bearerAuth: [] }] },
    },
    async (request) => hevyPayload(request.auth.userId)
  );

  app.put(
    "/hevy",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("hevy", 30, 10)],
      schema: {
        tags: ["Settings"],
        summary: "Turn Hevy crossposting on or off and store the user's Hevy API key",
        security: [{ bearerAuth: [] }],
        body: UpdateHevySettingsSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const b = request.body;
      const current = await getHevySettings(db, request.auth.userId);
      let apiKey: string | null | undefined;
      if (b.clear_api_key) apiKey = null;
      else if (b.api_key) {
        try {
          await testHevyKey(b.api_key);
        } catch (err) {
          const e = err as HevyCrosspostError;
          return reply.code(e.statusCode === 429 ? 429 : 400).send({ error: "hevy_key_rejected", message: e.message });
        }
        apiKey = b.api_key;
      }
      const hasKey = apiKey === undefined ? !!current.apiKey : !!apiKey;
      if (b.enabled && !hasKey) {
        return reply.code(400).send({ error: "hevy_key_missing", message: "Add your Hevy API key first." });
      }
      await saveHevySettings(db, request.auth.userId, {
        enabled: b.clear_api_key ? false : b.enabled,
        apiKey,
      });
      return hevyPayload(request.auth.userId);
    }
  );

  app.post(
    "/hevy/test",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("hevy", 30, 10)],
      schema: { tags: ["Settings"], summary: "Check the stored Hevy API key against Hevy", security: [{ bearerAuth: [] }] },
    },
    async (request, reply) => {
      const s = await getHevySettings(getDb(), request.auth.userId);
      if (!s.apiKey) return reply.code(400).send({ error: "hevy_key_missing", message: "Add your Hevy API key first." });
      try {
        const r = await diagnoseHevy(s.apiKey);
        return { ok: true, name: r.name, exercise_pages: r.exercise_pages };
      } catch (err) {
        const e = err as HevyCrosspostError;
        return reply.code(400).send({ error: "hevy_key_rejected", message: e.message });
      }
    }
  );

  app.get(
    "/ai",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Settings"],
        summary: "Get effective AI meal parser provider configuration",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => buildAiSettingsPayload(request.auth.userId)
  );

  app.put(
    "/ai",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Settings"],
        summary: "Update personal AI meal parser provider override (or clear to use server default)",
        security: [{ bearerAuth: [] }],
        body: UpdateAiSettingsSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const body = request.body;

      if (body.use_server_default) {
        await db.delete(userAiSettings).where(eq(userAiSettings.userId, request.auth.userId));
        return buildAiSettingsPayload(request.auth.userId);
      }

      const may = await mayUsePersonalAi(db, request.auth.userId, personalAiUrl(body.provider, body.base_url));
      if (may === "off") {
        return reply.code(403).send({
          error: "personal_ai_off",
          message: "The administrator has turned off personal AI keys on this server.",
        });
      }
      if (may === "address") {
        return reply.code(403).send({
          error: "ai_url_not_allowed",
          message: `Only administrators can use this address or their own Ollama. You can use ${KNOWN_AI_HOSTS.join(", ")} with your own key.`,
        });
      }

      const [existing] = await db
        .select()
        .from(userAiSettings)
        .where(eq(userAiSettings.userId, request.auth.userId))
        .limit(1);

      let encrypted = existing?.apiKeyEncrypted ?? null;
      if (body.clear_api_key) {
        encrypted = null;
      } else if (body.api_key && body.api_key.trim().length > 0) {
        encrypted = encryptSecret(body.api_key.trim());
      }

      await db
        .insert(userAiSettings)
        .values({
          userId: request.auth.userId,
          provider: body.provider,
          baseUrl: body.base_url?.trim() || null,
          model: body.model?.trim() || null,
          apiKeyEncrypted: encrypted,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: userAiSettings.userId,
          set: {
            provider: body.provider,
            baseUrl: body.base_url?.trim() || null,
            model: body.model?.trim() || null,
            apiKeyEncrypted: encrypted,
            updatedAt: new Date(),
          },
        });

      return buildAiSettingsPayload(request.auth.userId);
    }
  );

  app.put(
    "/server/ai/personal",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Settings"],
        summary: "Admin-only: whether users may use their own AI key and model",
        security: [{ bearerAuth: [] }],
        body: z.object({ allowed: z.boolean() }),
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, "AI settings"))) return;
      await setPersonalAiAllowed(getDb(), request.body.allowed);
      return buildAiSettingsPayload(request.auth.userId);
    }
  );

  app.put(
    "/server/ai",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Settings"],
        summary: "Admin-only: update server-wide AI meal parser provider shared by all users",
        security: [{ bearerAuth: [] }],
        body: UpdateAiSettingsSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [userRow] = await db
        .select({ isAdmin: users.isAdmin })
        .from(users)
        .where(eq(users.id, request.auth.userId))
        .limit(1);

      if (!userRow?.isAdmin) {
        return reply.code(403).send({
          error: "forbidden",
          message: "Only server administrators can modify the server-wide AI configuration.",
        });
      }

      const body = request.body;
      if (body.use_server_default) {
        await db.delete(serverSettings).where(eq(serverSettings.key, "ai_config"));
        return buildAiSettingsPayload(request.auth.userId);
      }

      const existing = await getServerAiSetting(db);
      let encrypted = existing?.apiKeyEncrypted ?? null;
      if (body.clear_api_key) {
        encrypted = null;
      } else if (body.api_key && body.api_key.trim().length > 0) {
        encrypted = encryptSecret(body.api_key.trim());
      }

      const payload: StoredServerAiConfig = {
        provider: body.provider,
        baseUrl: body.base_url?.trim() || null,
        model: body.model?.trim() || null,
        apiKeyEncrypted: encrypted,
        updatedAt: new Date().toISOString(),
      };

      await db
        .insert(serverSettings)
        .values({
          key: "ai_config",
          value: payload as Record<string, unknown>,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: serverSettings.key,
          set: {
            value: payload as Record<string, unknown>,
            updatedAt: new Date(),
          },
        });

      return buildAiSettingsPayload(request.auth.userId);
    }
  );
};
