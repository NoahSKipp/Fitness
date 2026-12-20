import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { eq } from "drizzle-orm";
import { UpdateAiSettingsSchema } from "@anvil/shared";
import { getDb } from "../db/client.js";
import { serverSettings, userAiSettings, users } from "../db/schema.js";
import { decryptSecret, encryptSecret, maskSecret } from "../services/crypto.js";
import {
  getServerAiSetting,
  resolveServerAiConfigFromSources,
  resolveUserAiConfig,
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
    server_base_url: serverStored?.baseUrl ?? null,
    server_api_key_preview: isAdmin ? maskEncrypted(serverStored?.apiKeyEncrypted) : null,
    effective_provider: resolved.provider,
    effective_model: resolved.model,
    effective_configured: resolved.configured,
    effective_source: resolved.source,
    updated_at: row?.updatedAt.toISOString() ?? serverStored?.updatedAt ?? null,
  };
}

export const settingsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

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
    async (request) => {
      const db = getDb();
      const body = request.body;

      if (body.use_server_default) {
        await db.delete(userAiSettings).where(eq(userAiSettings.userId, request.auth.userId));
        return buildAiSettingsPayload(request.auth.userId);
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
