import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { AuthMethodsError, getAuthMethodsAdminView, updateAuthMethods } from "../services/auth-methods.js";
import { requireAdmin } from "./admin-foods.js";
import { resolvePublicBaseUrl } from "./auth.js";

const WHAT = "sign-in methods";

export const adminAuthRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const view = async (request: FastifyRequest) => ({
    ...(await getAuthMethodsAdminView()),
    google_redirect_uri: `${resolvePublicBaseUrl(request)}/api/v1/auth/google/callback`,
  });

  app.get(
    "/",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Admin"],
        summary: "Admin-only: which ways to sign in and register are on (secrets never returned)",
        security: [{ bearerAuth: [] }],
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      return view(request);
    }
  );

  const toggles = { login: z.boolean().optional(), register: z.boolean().optional() };
  app.put(
    "/",
    {
      preHandler: [app.authenticate([], { jwtOnly: true })],
      schema: {
        tags: ["Admin"],
        summary: "Admin-only: turn sign-in and registration methods on or off, store Google keys (encrypted)",
        security: [{ bearerAuth: [] }],
        body: z.object({
          local: z.object(toggles).optional(),
          google: z
            .object({
              ...toggles,
              client_id: z.string().max(300).optional(),
              client_secret: z.string().max(300).optional(),
              clear: z.boolean().optional(),
            })
            .optional(),
          authentik: z
            .object({
              ...toggles,
              register_url: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(500)]).optional(),
            })
            .optional(),
        }),
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      try {
        await updateAuthMethods(request.body);
      } catch (err) {
        if (err instanceof AuthMethodsError) return reply.code(400).send({ error: "invalid_auth_methods", message: err.message });
        throw err;
      }
      return reply.send(await view(request));
    }
  );
};
