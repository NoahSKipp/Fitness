import fp from "fastify-plugin";
import type { FastifyReply, FastifyRequest } from "fastify";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { API_KEY_SCOPES, type ApiKeyScope } from "@anvil/shared";
import { getDb } from "../db/client.js";
import { apiKeys, users } from "../db/schema.js";
import { sha256Hex } from "../services/crypto.js";

export interface AuthContext {
  userId: string;
  authType: "jwt" | "api_key";
  scopes: ApiKeyScope[];
  apiKeyId?: string;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthContext;
  }
  interface FastifyInstance {
    authenticate: (
      requiredScopes?: ApiKeyScope[],
      options?: { jwtOnly?: boolean }
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const IMPLIED_SCOPES: Partial<Record<ApiKeyScope, ApiKeyScope[]>> = {
  "nutrition:write": ["nutrition:read"],
  "workouts:write": ["workouts:read"],
  "routines:write": ["routines:read"],
  "metrics:write": ["metrics:read"],
};

function expandScopes(granted: string[]): Set<ApiKeyScope> {
  const result = new Set<ApiKeyScope>();
  for (const s of granted) {
    if ((API_KEY_SCOPES as readonly string[]).includes(s)) {
      const scope = s as ApiKeyScope;
      result.add(scope);
      const implied = IMPLIED_SCOPES[scope];
      if (implied) {
        for (const imp of implied) result.add(imp);
      }
    }
  }
  return result;
}

function extractBearerOrCookie(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = request.cookies?.anvil_token;
  if (cookieToken) return cookieToken;
  return null;
}

export const authPlugin = fp(async (app) => {
  app.decorateRequest("auth", undefined as unknown as AuthContext);

  app.decorate(
    "authenticate",
    (requiredScopes: ApiKeyScope[] = [], options?: { jwtOnly?: boolean }) => {
      return async (request: FastifyRequest, reply: FastifyReply) => {
        const token = extractBearerOrCookie(request);
        if (!token) {
          return reply.code(401).send({
            error: "unauthorized",
            message: "Authentication required. Provide a Bearer JWT or scoped API key.",
          });
        }

        if (token.startsWith("anv_")) {
          if (options?.jwtOnly) {
            return reply.code(403).send({
              error: "forbidden",
              message: "This endpoint requires a web session JWT, not an API key.",
            });
          }

          const db = getDb();
          const hash = sha256Hex(token);
          const now = new Date();
          const [keyRow] = await db
            .select({
              id: apiKeys.id,
              userId: apiKeys.userId,
              scopes: apiKeys.scopes,
            })
            .from(apiKeys)
            .where(
              and(
                eq(apiKeys.keyHash, hash),
                isNull(apiKeys.revokedAt),
                or(isNull(apiKeys.expiresAt), gt(apiKeys.expiresAt, now))
              )
            )
            .limit(1);

          if (!keyRow) {
            return reply.code(401).send({
              error: "invalid_api_key",
              message: "API key is invalid, expired, or revoked.",
            });
          }

          const expanded = expandScopes(keyRow.scopes);
          const allowExerciseCatalogForRoutines =
            request.url.startsWith("/api/v1/exercises") &&
            request.method === "GET" &&
            expanded.has("routines:write");

          if (requiredScopes.length > 0 && !allowExerciseCatalogForRoutines) {
            const hasAnyOrAll = requiredScopes.every((scope) => expanded.has(scope));
            if (!hasAnyOrAll) {
              return reply.code(403).send({
                error: "insufficient_scope",
                message: "API key lacks required scope(s).",
                required: requiredScopes,
                granted: Array.from(expanded),
              });
            }
          }

          request.auth = {
            userId: keyRow.userId,
            authType: "api_key",
            scopes: Array.from(expanded),
            apiKeyId: keyRow.id,
          };

          // Update lastUsedAt without blocking the response
          void db
            .update(apiKeys)
            .set({ lastUsedAt: now })
            .where(eq(apiKeys.id, keyRow.id))
            .catch(() => {});
          return;
        }

        let decoded: { sub: string; sv?: number };
        try {
          decoded = await request.jwtVerify<{ sub: string; sv?: number }>();
        } catch {
          return reply.code(401).send({
            error: "invalid_token",
            message: "Invalid or expired JWT token.",
          });
        }
          if (!decoded?.sub) {
            return reply.code(401).send({
              error: "invalid_token",
              message: "JWT token payload missing subject.",
            });
          }
          // Other signed tickets (one-time login codes) carry no subject and are not sessions
          if (!decoded.sub) return reply.code(401).send({ error: "invalid_token", message: "Invalid or expired JWT token." });
          const [user] = await getDb()
            .select({ sessionVersion: users.sessionVersion })
            .from(users)
            .where(eq(users.id, decoded.sub))
            .limit(1);
          if (!user || user.sessionVersion !== (decoded.sv ?? 0)) {
            return reply.code(401).send({ error: "session_ended", message: "Please sign in again." });
          }
          request.auth = {
            userId: decoded.sub,
            authType: "jwt",
            scopes: [...API_KEY_SCOPES],
          };
      };
    }
  );
});
