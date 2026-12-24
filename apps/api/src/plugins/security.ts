import crypto from "node:crypto";
import fp from "fastify-plugin";
import { getConfig } from "../config.js";
import { clientKey, hit, tooMany } from "../services/rate-limit.js";

/** Browser protections for every response, and a general limit per address. */
export const securityPlugin = fp<{ indexHtml?: string }>(async (app, opts) => {
  const cfg = getConfig();
  // The only inline scripts allowed are the ones in our own page
  const hashes = [...(opts.indexHtml ?? "").matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${crypto.createHash("sha256").update(m[1]).digest("base64")}'`
  );
  const csp = [
    "default-src 'self'",
    `script-src ${["'self'", ...hashes].join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https: http:",
    "media-src 'self' data: blob: https: http:",
    "font-src 'self' data:",
    "connect-src 'self' data: blob: https://api.github.com",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join("; ");

  app.addHook("onRequest", async (request, reply) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("X-Frame-Options", "SAMEORIGIN");
    if (!request.url.startsWith("/api/docs")) reply.header("Content-Security-Policy", csp);
    if (cfg.HOSTED_SERVICE) reply.header("Strict-Transport-Security", "max-age=31536000");
    if (!request.url.startsWith("/api/")) return;
    reply.header("Cache-Control", "no-store");
    const wait = hit(`all:${clientKey(request)}`, 900, 1);
    if (wait) return tooMany(reply, wait);
  });
});
