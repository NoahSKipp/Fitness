import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { getDb } from "../db/client.js";
import { computeRanks } from "../services/ranks.js";

export const rankRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  app.get(
    "/",
    {
      preHandler: [app.authenticate(["workouts:read"])],
      schema: {
        tags: ["Ranks"],
        summary: "Strength ranks (Bronze to Champion) for the big lifts",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request) => computeRanks(getDb(), request.auth.userId)
  );
};
