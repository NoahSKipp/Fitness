import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { limit } from "../services/rate-limit.js";
import { progressPhotos } from "../db/schema.js";

function serialize(r: typeof progressPhotos.$inferSelect, withImage: boolean) {
  return {
    id: r.id,
    taken_date: r.takenDate,
    pose: r.pose,
    weight_kg: r.weightKg,
    note: r.note,
    ...(withImage ? { image: r.image } : {}),
    created_at: r.createdAt.toISOString(),
  };
}

export const progressPhotoRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();

  app.get(
    "/",
    {
      preHandler: [app.authenticate(["metrics:read"]), limit("photos", 30, 1)],
      schema: {
        tags: ["Metrics"],
        summary: "List progress photos (newest first)",
        security: [{ bearerAuth: [] }],
        querystring: z.object({ limit: z.coerce.number().int().min(1).max(200).default(60) }),
      },
    },
    async (request) => {
      const rows = await getDb()
        .select()
        .from(progressPhotos)
        .where(eq(progressPhotos.userId, request.auth.userId))
        .orderBy(desc(progressPhotos.takenDate), desc(progressPhotos.createdAt))
        .limit(request.query.limit);
      return { photos: rows.map((r) => serialize(r, true)) };
    }
  );

  app.post(
    "/",
    {
      preHandler: [app.authenticate(["metrics:write"]), limit("photo-upload", 60, 60)],
      schema: {
        tags: ["Metrics"],
        summary: "Add a progress photo (client-resized JPEG/PNG/WebP data URL)",
        security: [{ bearerAuth: [] }],
        body: z.object({
          image: z
            .string()
            .max(900_000)
            .regex(/^data:image\/(jpeg|png|webp);base64,/, "Photo must be a JPEG, PNG or WebP image."),
          taken_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          pose: z.enum(["front", "side", "back", "other"]).default("front"),
          weight_kg: z.number().positive().max(700).nullable().optional(),
          note: z.string().trim().max(300).nullable().optional(),
        }),
      },
    },
    async (request, reply) => {
      const b = request.body;
      const [{ n }] = await getDb()
        .select({ n: sql<number>`count(*)::int` })
        .from(progressPhotos)
        .where(eq(progressPhotos.userId, request.auth.userId));
      if (n >= 1000) {
        return reply.code(409).send({ error: "too_many_photos", message: "You have 1,000 progress photos. Delete some to add new ones." });
      }
      const [created] = await getDb()
        .insert(progressPhotos)
        .values({
          userId: request.auth.userId,
          image: b.image,
          takenDate: b.taken_date,
          pose: b.pose,
          weightKg: b.weight_kg ?? null,
          note: b.note || null,
        })
        .returning();
      return reply.code(201).send({ photo: serialize(created, true) });
    }
  );

  app.delete(
    "/:id",
    {
      preHandler: [app.authenticate(["metrics:write"])],
      schema: {
        tags: ["Metrics"],
        summary: "Delete a progress photo",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: z.uuid() }),
      },
    },
    async (request, reply) => {
      const [deleted] = await getDb()
        .delete(progressPhotos)
        .where(
          and(eq(progressPhotos.id, request.params.id), eq(progressPhotos.userId, request.auth.userId))
        )
        .returning({ id: progressPhotos.id });
      if (!deleted) return reply.code(404).send({ error: "not_found", message: "Photo not found." });
      return { ok: true };
    }
  );
};
