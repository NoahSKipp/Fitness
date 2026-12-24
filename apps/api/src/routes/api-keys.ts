import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { CreateApiKeySchema } from "@anvil/shared";
import { limit } from "../services/rate-limit.js";
import { getDb } from "../db/client.js";
import { apiKeys } from "../db/schema.js";
import { generateApiKey } from "../services/crypto.js";

function serializeKey(row: typeof apiKeys.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    key_prefix: row.keyPrefix,
    scopes: row.scopes,
    last_used_at: row.lastUsedAt?.toISOString() ?? null,
    expires_at: row.expiresAt?.toISOString() ?? null,
    revoked_at: row.revokedAt?.toISOString() ?? null,
    created_at: row.createdAt.toISOString(),
  };
}

export const apiKeysRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["API Keys"],
        summary: "List scoped API keys for the current user",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => {
      const db = getDb();
      const rows = await db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.userId, request.auth.userId))
        .orderBy(desc(apiKeys.createdAt));
      return { keys: rows.map(serializeKey) };
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate([], { jwtOnly: true }), limit("api-key", 20, 60)],
      schema: {
        tags: ["API Keys"],
        summary: "Create a new scoped API key (secret returned once)",
        security: [{ bearerAuth: [] }],
        body: CreateApiKeySchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const generated = generateApiKey();
      const expiresAt = request.body.expires_at ? new Date(request.body.expires_at) : null;
      const [created] = await db
        .insert(apiKeys)
        .values({
          userId: request.auth.userId,
          name: request.body.name.trim(),
          keyPrefix: generated.prefix,
          keyHash: generated.hash,
          scopes: request.body.scopes,
          expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
        })
        .returning();

      return reply.code(201).send({
        ...serializeKey(created),
        key: generated.rawKey,
      });
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["API Keys"],
        summary: "Revoke an API key",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [updated] = await db
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(and(eq(apiKeys.id, request.params.id), eq(apiKeys.userId, request.auth.userId)))
        .returning();
      if (!updated) {
        return reply.code(404).send({ error: "not_found", message: "API key not found." });
      }
      return reply.send({ ok: true, id: updated.id, revoked_at: updated.revokedAt?.toISOString() });
    }
  );
};
