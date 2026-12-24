import type { FastifyPluginAsync } from "fastify";
import { checkDbHealth } from "../db/client.js";

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    "/health",
    {
      schema: {
        tags: ["System"],
        summary: "Health check",
        description: "Returns service health, database connectivity, uptime, and version.",
      },
    },
    async (_request, reply) => {
      const dbOk = await checkDbHealth();
      const status = dbOk ? "ok" : "degraded";
      return reply.code(dbOk ? 200 : 503).send({
        status,
        db: dbOk ? "connected" : "disconnected",
        uptime_seconds: Math.round(process.uptime()),
        version: "0.47.0",
        timestamp: new Date().toISOString(),
      });
    }
  );
};
