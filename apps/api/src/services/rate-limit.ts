import type { FastifyReply, FastifyRequest } from "fastify";
import { getConfig } from "../config.js";

const MINUTE = 60_000;
const counters = new Map<string, { n: number; until: number }>();
let lastSweep = 0;

export function resetRateLimitsForTests(): void {
  counters.clear();
}

/** Counts one use. Returns the seconds to wait once there were more than `max` in the window, else 0. */
export function hit(key: string, max: number, minutes: number): number {
  if (!getConfig().RATE_LIMIT) return 0;
  const now = Date.now();
  if (now - lastSweep > MINUTE) {
    lastSweep = now;
    for (const [k, c] of counters) if (c.until <= now) counters.delete(k);
  }
  let c = counters.get(key);
  if (!c || c.until <= now) counters.set(key, (c = { n: 0, until: now + minutes * MINUTE }));
  c.n++;
  return c.n > max ? Math.ceil((c.until - now) / 1000) : 0;
}

/** Like `hit`, but only looks. */
export function isOver(key: string, max: number): number {
  const c = counters.get(key);
  return getConfig().RATE_LIMIT && c && c.until > Date.now() && c.n >= max ? Math.ceil((c.until - Date.now()) / 1000) : 0;
}

/** Starts counting anew. */
export function forget(...keys: string[]): void {
  for (const key of keys) counters.delete(key);
}

export function tooMany(reply: FastifyReply, seconds: number) {
  const wait = seconds > 90 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
  return reply
    .code(429)
    .header("Retry-After", String(seconds))
    .send({ error: "too_many_requests", message: `Too many tries. Please wait ${wait}.` });
}

/** One home line usually owns a whole /64 of IPv6 addresses, so those count as one. */
export function clientKey(request: FastifyRequest): string {
  const ip = request.ip.replace(/^::ffff:/, "");
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(":") : [];
    while (groups.length + end.length < 8) groups.push("0");
    groups.push(...end);
  }
  return groups.slice(0, 4).join(":");
}

/** Route guard. Per person when it runs after `authenticate`, otherwise per address. */
export function limit(name: string, max: number, minutes: number) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const who = request.auth ? request.auth.userId : clientKey(request);
    const wait = hit(`${name}:${who}`, max, minutes);
    if (wait) return tooMany(reply, wait);
  };
}
