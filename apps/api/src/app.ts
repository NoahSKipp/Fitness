import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import swagger from "@fastify/swagger";
import scalarApiReference from "@scalar/fastify-api-reference";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import { getConfig } from "./config.js";
import { authPlugin } from "./plugins/auth.js";
import { securityPlugin } from "./plugins/security.js";
import { errorHandlerPlugin } from "./plugins/error-handler.js";
import { healthRoutes } from "./routes/health.js";
import { authRoutes } from "./routes/auth.js";
import { apiKeysRoutes } from "./routes/api-keys.js";
import { settingsRoutes } from "./routes/settings.js";
import { exercisesRoutes } from "./routes/exercises.js";
import { routineFoldersRoutes } from "./routes/routine-folders.js";
import { routinesRoutes } from "./routes/routines.js";
import { workoutsRoutes } from "./routes/workouts.js";
import { foodsRoutes } from "./routes/foods.js";
import { recipesRoutes } from "./routes/recipes.js";
import { nutritionRoutes } from "./routes/nutrition.js";
import { metricsRoutes } from "./routes/metrics.js";
import { analyticsRoutes } from "./routes/analytics.js";
import { healthConnectRoutes } from "./routes/health-connect.js";
import { socialRoutes } from "./routes/social.js";
import { notificationRoutes } from "./routes/notifications.js";
import { challengeRoutes } from "./routes/challenges.js";
import { progressPhotoRoutes } from "./routes/progress-photos.js";
import { rankRoutes } from "./routes/ranks.js";
import { adminAuthRoutes } from "./routes/admin-auth.js";
import { adminMailRoutes } from "./routes/admin-mail.js";
import { adminModerationRoutes } from "./routes/admin-moderation.js";
import { adminFoodsRoutes } from "./routes/admin-foods.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function buildApp(options?: { logger?: boolean }): Promise<FastifyInstance> {
  const cfg = getConfig();
  const app = Fastify({
    logger: (options?.logger ?? cfg.NODE_ENV !== "test") && {
      serializers: {
        // Sign-in addresses carry one-time codes, which do not belong in a log
        req: (r: FastifyRequest) => ({
          method: r.method,
          url: r.url.startsWith("/api/v1/auth/") ? r.url.split("?")[0] : r.url,
          remoteAddress: r.ip,
        }),
      },
    },
    trustProxy: cfg.TRUST_PROXY === "none" ? false : cfg.TRUST_PROXY.split(",").map((s) => s.trim()),
    bodyLimit: 4 * 1024 * 1024, // photos and long workouts; imports and meal photos allow more
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // Serve built frontend PWA if present
  const webDistCandidates = [
    path.resolve(__dirname, "../../web/dist"),
    path.resolve(__dirname, "../../../web/dist"),
    path.resolve(process.cwd(), "apps/web/dist"),
  ];
  const webDist = webDistCandidates.find((p) => fs.existsSync(path.join(p, "index.html")));

  await app.register(errorHandlerPlugin);
  await app.register(securityPlugin, {
    indexHtml: webDist ? fs.readFileSync(path.join(webDist, "index.html"), "utf8") : undefined,
  });

  await app.register(cors, {
    origin: cfg.CORS_ORIGIN === "*" ? "*" : cfg.CORS_ORIGIN.split(",").map((s) => s.trim()),
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept"],
    // Never let just any website use the sign-in cookie
    credentials: cfg.CORS_ORIGIN !== "*",
  });

  await app.register(cookie);
  await app.register(jwt, {
    secret: cfg.JWT_SECRET,
    cookie: { cookieName: "anvil_token", signed: false },
  });

  await app.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  });

  app.addContentTypeParser("text/csv", { parseAs: "string" }, (_req, body, done) => {
    done(null, body);
  });

  await app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "Anvil Unified Fitness & Nutrition API",
        version: "0.54.0",
        description:
          "AI-first REST API for strength tracking, routines, personal records, nutrition and AI meal logging. Authenticate using a Web Session JWT or a scoped API key (`Authorization: Bearer anv_...`).",
      },
      servers: [{ url: "/", description: "Current host" }],
      tags: [
        { name: "System", description: "Health & status" },
        { name: "Auth", description: "Authentication & profile preferences" },
        { name: "API Keys", description: "Scoped Bearer API key management" },
        { name: "Settings", description: "AI provider settings (server-wide admin & personal override)" },
        { name: "Nutrition", description: "Daily calorie/macro logging, goals, water & summaries" },
        { name: "Foods", description: "Local, OpenFoodFacts, USDA FoodData Central search & barcode lookup" },
        { name: "Recipes", description: "Multi-ingredient custom recipes" },
        { name: "AI", description: "Provider-agnostic meal image/text parser" },
        { name: "Exercises", description: "Exercise catalog, media, custom lifts, ghost sets & 1RM history" },
        { name: "Routines", description: "Routine folders and structured routine builder (supersets, rest timers, RPE)" },
        { name: "Workouts", description: "Active workout drafts, history, programmatic logging & PR detection" },
        { name: "Body Metrics", description: "Weight, body fat %, and circumference measurements" },
        { name: "Health Connect", description: "Android Health Connect daily sync & summaries" },
        { name: "Social", description: "Friends, workout feed, likes, comments & copy-routine" },
        { name: "Notifications", description: "Follows, follow requests, likes & comments you received" },
        { name: "Analytics", description: "Muscle volume, streaks, 1RM trends & unified correlations" },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            description: "Session JWT token or scoped API Key (anv_...)",
          },
        },
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(authPlugin);

  // OpenAPI JSON endpoint
  app.get("/api/openapi.json", { schema: { hide: true } }, async () => {
    return app.swagger();
  });

  // Scalar interactive API docs at /api/docs
  await app.register(scalarApiReference, {
    routePrefix: "/api/docs",
    configuration: {
      url: "/api/openapi.json",
      theme: "kepler",
      metaData: { title: "Anvil API Reference" },
    },
  });

  // Core routes
  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: "/api/v1/auth" });
  await app.register(apiKeysRoutes, { prefix: "/api/v1/api-keys" });
  await app.register(settingsRoutes, { prefix: "/api/v1/settings" });
  await app.register(exercisesRoutes, { prefix: "/api/v1/exercises" });
  await app.register(routineFoldersRoutes, { prefix: "/api/v1/routine-folders" });
  await app.register(routinesRoutes, { prefix: "/api/v1/routines" });
  await app.register(workoutsRoutes, { prefix: "/api/v1/workouts" });
  await app.register(foodsRoutes, { prefix: "/api/v1/foods" });
  await app.register(recipesRoutes, { prefix: "/api/v1/recipes" });
  await app.register(nutritionRoutes, { prefix: "/api/v1/nutrition" });
  await app.register(metricsRoutes, { prefix: "/api/v1/metrics" });
  await app.register(analyticsRoutes, { prefix: "/api/v1/analytics" });
  await app.register(healthConnectRoutes, { prefix: "/api/v1/health-connect" });
  await app.register(socialRoutes, { prefix: "/api/v1/social" });
  await app.register(notificationRoutes, { prefix: "/api/v1/notifications" });
  await app.register(challengeRoutes, { prefix: "/api/v1/challenges" });
  await app.register(progressPhotoRoutes, { prefix: "/api/v1/progress-photos" });
  await app.register(rankRoutes, { prefix: "/api/v1/ranks" });
  await app.register(adminAuthRoutes, { prefix: "/api/v1/admin/auth" });
  await app.register(adminMailRoutes, { prefix: "/api/v1/admin/mail" });
  await app.register(adminModerationRoutes, { prefix: "/api/v1/admin/moderation" });
  await app.register(adminFoodsRoutes, { prefix: "/api/v1/admin/food-databases" });

  if (webDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: "/",
      wildcard: false,
    });

    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith("/api/") || request.url === "/health") {
        return reply.code(404).send({
          error: "not_found",
          message: `Route ${request.method} ${request.url} not found.`,
        });
      }
      return reply.sendFile("index.html");
    });
  }

  return app;
}
