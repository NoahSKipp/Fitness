import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { getFoodProviderAdminView, updateFoodProviderConfig } from "../services/food-provider-config.js";
import { BLS_OFFICIAL_URL, getBlsInfo, getBlsStatus, startBlsImport } from "../services/bls-import.js";

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply, what = "food databases"): Promise<boolean> {
  const [row] = await getDb()
    .select({ isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, request.auth.userId))
    .limit(1);
  if (!row?.isAdmin) {
    reply.code(403).send({ error: "forbidden", message: `Only server administrators can manage ${what}.` });
    return false;
  }
  return true;
}

export const adminFoodsRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Admin"],
        summary: "Admin-only: imported food databases and their import status",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return;
      return { databases: [await getBlsInfo()], default_bls_url: BLS_OFFICIAL_URL };
    }
  );

  app.get(
    "/providers",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Admin"],
        summary: "Admin-only: online food search providers (enabled state, key status; secrets never returned)",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return;
      return getFoodProviderAdminView();
    }
  );

  app.put(
    "/providers",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Admin"],
        summary: "Admin-only: enable providers and store API keys (encrypted)",
        security: [{ bearerAuth: [] }],
        body: z.object({
          openfoodfacts: z.object({ enabled: z.boolean().optional() }).optional(),
          swissfood: z.object({ enabled: z.boolean().optional() }).optional(),
          usda: z
            .object({
              enabled: z.boolean().optional(),
              api_key: z.string().max(200).optional(),
              clear_key: z.boolean().optional(),
            })
            .optional(),
          fatsecret: z
            .object({
              enabled: z.boolean().optional(),
              client_id: z.string().max(200).optional(),
              client_secret: z.string().max(300).optional(),
              clear: z.boolean().optional(),
            })
            .optional(),
        }),
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return;
      await updateFoodProviderConfig(request.body);
      return getFoodProviderAdminView();
    }
  );

  app.get(
    "/bls/status",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: { tags: ["Admin"], summary: "Admin-only: BLS import progress", security: [{ bearerAuth: [] }] },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return;
      return getBlsStatus();
    }
  );

  app.post(
    "/bls/import",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Admin"],
        summary: "Admin-only: download and import the official BLS release (runs in the background)",
        security: [{ bearerAuth: [] }],
        body: z.object({ url: z.url().optional() }).optional(),
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return;
      try {
        startBlsImport({ url: request.body?.url });
      } catch (err) {
        return reply.code(409).send({ error: "conflict", message: err instanceof Error ? err.message : "Busy" });
      }
      return reply.code(202).send(getBlsStatus());
    }
  );

  app.post(
    "/bls/upload",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Admin"],
        summary: "Admin-only: import a BLS release ZIP/XLSX uploaded from your computer (offline servers)",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply))) return;
      const file = await request.file({ limits: { fileSize: 80 * 1024 * 1024 } });
      if (!file) return reply.code(400).send({ error: "invalid_request", message: "Attach the BLS .zip or .xlsx file." });
      const buf = await file.toBuffer();
      try {
        startBlsImport({ archive: buf, name: file.filename });
      } catch (err) {
        return reply.code(409).send({ error: "conflict", message: err instanceof Error ? err.message : "Busy" });
      }
      return reply.code(202).send(getBlsStatus());
    }
  );
};
