import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  CreateRoutineFolderSchema,
  ReorderIdsSchema,
  UpdateRoutineFolderSchema,
} from "@ironspark/shared";
import { getDb } from "../db/client.js";
import { routineFolders } from "../db/schema.js";

function serializeFolder(f: typeof routineFolders.$inferSelect) {
  return {
    id: f.id,
    name: f.name,
    sort_order: f.sortOrder,
    is_archived: f.isArchived,
    created_at: f.createdAt.toISOString(),
    updated_at: f.updatedAt.toISOString(),
  };
}

export const routineFoldersRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    {
      preHandler: [app.authenticate(["routines:read"])],
      schema: {
        tags: ["Routines"],
        summary: "List routine folders",
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          include_archived: z
            .union([z.boolean(), z.enum(["true", "false"])])
            .optional()
            .transform((v) => v === true || v === "true"),
        }),
      },
    },
    async (request) => {
      const db = getDb();
      const conds = [eq(routineFolders.userId, request.auth.userId)];
      if (!request.query.include_archived) {
        conds.push(eq(routineFolders.isArchived, false));
      }
      const rows = await db
        .select()
        .from(routineFolders)
        .where(and(...conds))
        .orderBy(asc(routineFolders.sortOrder), asc(routineFolders.createdAt));
      return { folders: rows.map(serializeFolder) };
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Create a routine folder",
        security: [{ bearerAuth: [] }],
        body: CreateRoutineFolderSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const existing = await db
        .select({ sortOrder: routineFolders.sortOrder })
        .from(routineFolders)
        .where(eq(routineFolders.userId, request.auth.userId));
      const nextSort =
        request.body.sort_order ??
        (existing.length > 0 ? Math.max(...existing.map((e) => e.sortOrder)) + 1 : 0);

      const [created] = await db
        .insert(routineFolders)
        .values({
          userId: request.auth.userId,
          name: request.body.name.trim(),
          sortOrder: nextSort,
        })
        .returning();

      return reply.code(201).send({ folder: serializeFolder(created) });
    }
  );

  app.put(
    "/reorder",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Reorder routine folders",
        security: [{ bearerAuth: [] }],
        body: ReorderIdsSchema,
      },
    },
    async (request) => {
      const db = getDb();
      await db.transaction(async (tx) => {
        for (const item of request.body.items) {
          await tx
            .update(routineFolders)
            .set({ sortOrder: item.sort_order, updatedAt: new Date() })
            .where(and(eq(routineFolders.id, item.id), eq(routineFolders.userId, request.auth.userId)));
        }
      });
      return { ok: true };
    }
  );

  app.put(
    "/:id",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Update a routine folder",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
        body: UpdateRoutineFolderSchema,
      },
    },
    async (request, reply) => {
      const db = getDb();
      const updates: Partial<typeof routineFolders.$inferInsert> = { updatedAt: new Date() };
      if (request.body.name !== undefined) updates.name = request.body.name.trim();
      if (request.body.sort_order !== undefined) updates.sortOrder = request.body.sort_order;
      if (request.body.is_archived !== undefined) updates.isArchived = request.body.is_archived;

      const [updated] = await db
        .update(routineFolders)
        .set(updates)
        .where(and(eq(routineFolders.id, request.params.id), eq(routineFolders.userId, request.auth.userId)))
        .returning();
      if (!updated) {
        return reply.code(404).send({ error: "not_found", message: "Folder not found." });
      }
      return reply.send({ folder: serializeFolder(updated) });
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate(["routines:write"])],
      schema: {
        tags: ["Routines"],
        summary: "Delete a routine folder (routines are kept and unassigned)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const db = getDb();
      const [deleted] = await db
        .delete(routineFolders)
        .where(and(eq(routineFolders.id, request.params.id), eq(routineFolders.userId, request.auth.userId)))
        .returning({ id: routineFolders.id });
      if (!deleted) {
        return reply.code(404).send({ error: "not_found", message: "Folder not found." });
      }
      return reply.send({ ok: true, id: deleted.id });
    }
  );
};
