import { afterAll, beforeAll, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { inArray } from "drizzle-orm";
import { addDaysIsoDate, todayIsoDate } from "@anvil/shared";
import { buildApp } from "../app.js";
import { closeDb, getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { users } from "../db/schema.js";
import { dayStreaks } from "../services/breaks.js";
import { longestWeekStreak } from "../services/year-review.js";

type Person = { id: string; auth: Record<string, string> };
let app: FastifyInstance;
let author: Person;
let viewer: Person;
const today = todayIsoDate();
const day = (n: number) => addDaysIsoDate(today, n);
const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, who: Person, payload?: object) =>
  app.inject({ method, url: `/api/v1${url}`, headers: who.auth, ...(payload ? { payload } : {}) });
const seen = async () => (await call("GET", `/social/profile/${author.id}`, viewer)).json();

beforeAll(async () => {
  await runMigrations();
  app = await buildApp({ logger: false });
  const register = async (name: string): Promise<Person> => {
    const r = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: `break-${name}-${Date.now()}@anvil.local`, password: "StrongPassword123!", display_name: name },
    });
    return { id: r.json().user.id, auth: { Authorization: `Bearer ${r.json().token}` } };
  };
  author = await register("author");
  viewer = await register("viewer");
});
afterAll(async () => {
  await getDb().delete(users).where(inArray(users.id, [author.id, viewer.id]));
  await app.close();
  await closeDb();
});

it("shows a break on the profile and in the feed, and follows changes", async () => {
  expect((await call("GET", "/social/break", author)).json()).toEqual({ break: null, posted: false });
  const made = await call("PUT", "/social/break", author, { start_date: day(-3), end_date: day(5), reason: " Holiday ", post: true });
  expect(made.json()).toEqual({ break: { start_date: day(-3), end_date: day(5), reason: "Holiday", status: "active" }, posted: true });
  let profile = await seen();
  expect(profile.break).toMatchObject({ reason: "Holiday", status: "active" });
  expect(profile.posts[0]).toMatchObject({ title: "Taking a break", caption: "Holiday", workout: null, break: { start_date: day(-3), end_date: day(5) } });

  // Open end, no reason: the same break and the same post
  await call("PUT", "/social/break", author, { start_date: day(-3), post: true });
  profile = await seen();
  expect(profile.posts).toHaveLength(1);
  expect(profile.posts[0]).toMatchObject({ caption: null, break: { end_date: null } });
  await call("PUT", "/social/break", author, { start_date: day(-3), post: false });
  expect((await seen()).posts).toHaveLength(0);
});

it("hides it with a private profile, and ends it", async () => {
  await call("PATCH", "/auth/me", author, { is_private: true });
  const locked = await seen();
  expect(locked.profile_locked).toBe(true);
  expect(locked.break).toBeNull();
  await call("PATCH", "/auth/me", author, { is_private: false });

  await call("DELETE", "/social/break", author);
  expect((await call("GET", "/social/break", author)).json().break).toBeNull();
  await call("PUT", "/social/break", author, { start_date: day(4), end_date: day(9), post: true });
  expect((await seen()).break.status).toBe("upcoming");
  await call("DELETE", "/social/break", author);
  expect(await seen()).toMatchObject({ break: null, posts: [] });
});

it("refuses dates that make no sense", async () => {
  for (const body of [
    { start_date: day(3), end_date: day(1) },
    { start_date: day(-9), end_date: day(-2) },
    { start_date: day(900) },
    { start_date: "soon" },
  ]) {
    expect((await call("PUT", "/social/break", author, body)).statusCode).toBe(400);
  }
});

it("keeps streaks through a break", () => {
  const active = new Set(["2026-01-01", "2026-01-02", "2026-01-08"]);
  expect(dayStreaks(active, "2026-01-09", [])).toEqual({ current: 1, longest: 2 });
  expect(dayStreaks(active, "2026-01-09", [{ startDate: "2026-01-03", endDate: "2026-01-07" }])).toEqual({ current: 3, longest: 3 });
  expect(dayStreaks(active, "2026-02-01", [{ startDate: "2026-01-09", endDate: null }])).toEqual({ current: 1, longest: 2 });
  expect(dayStreaks(new Set(), "2026-02-01", [])).toEqual({ current: 0, longest: 0 });
  const weeks = ["2026-01-05", "2026-01-26"];
  expect(longestWeekStreak(weeks)).toBe(1);
  expect(longestWeekStreak(weeks, [{ startDate: "2026-01-12", endDate: "2026-01-20" }])).toBe(2);
});
