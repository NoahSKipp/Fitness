import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { eq } from "drizzle-orm";
import { UpdateAiSettingsSchema } from "@ironspark/shared";
import { getDb } from "../db/client.js";
import { userAiSettings } from "../db/schema.js";
import { getConfig } from "../config.js";
import { decryptSecret, encryptSecret, maskSecret } from "../services/crypto.js";
import { resolveUserAiConfig } from "../services/ai-meal-parser.js";

export const settingsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/ai",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Settings"],
        summary: "Get AI meal parser provider configuration",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const db = getDb();
      const cfg = getConfig();
      const [row] = await db
        .select()
        .from(userAiSettings)
        .where(eq(userAiSettings.userId, request.auth.userId))
        .limit(1);

      let preview: string | null = null;
      if (row?.apiKeyEncrypted) {
        try {
          preview = maskSecret(decryptSecret(row.apiKeyEncrypted));
        } catch {
          preview = "••••••";
        }
      }

      const resolved = await resolveUserAiConfig(db, request.auth.userId);
      const envFallbackConfigured =
        Boolean(cfg.GEMINI_API_KEY) || Boolean(cfg.OPENAI_API_KEY) || cfg.AI_PROVIDER === "ollama";

      return {
        provider: row?.provider ?? cfg.AI_PROVIDER,
        base_url: row?.baseUrl ?? null,
        model: row?.model ?? null,
        has_api_key: Boolean(row?.apiKeyEncrypted),
        api_key_preview: preview,
        env_fallback_configured: envFallbackConfigured,
        effective_provider: resolved.provider,
        effective_model: resolved.model,
        effective_configured: resolved.configured,
        updated_at: row?.updatedAt.toISOString() ?? null,
      };
    }
  );

  app.put(
    "/ai",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Settings"],
        summary: "Update AI meal parser provider configuration",
        security: [{ bearerAuth: [] }],
        body: UpdateAiSettingsSchema,
      },
    },
    async (request) => {
      const db = getDb();
      const body = request.body;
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

      const [saved] = await db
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
        })
        .returning();

      const resolved = await resolveUserAiConfig(db, request.auth.userId);
      let preview: string | null = null;
      if (saved.apiKeyEncrypted) {
        try {
          preview = maskSecret(decryptSecret(saved.apiKeyEncrypted));
        } catch {
          preview = "••••••";
        }
      }

      return {
        provider: saved.provider,
        base_url: saved.baseUrl,
        model: saved.model,
        has_api_key: Boolean(saved.apiKeyEncrypted),
        api_key_preview: preview,
        env_fallback_configured: resolved.configured,
        effective_provider: resolved.provider,
        effective_model: resolved.model,
        effective_configured: resolved.configured,
        updated_at: saved.updatedAt.toISOString(),
      };
    }
  );
};
