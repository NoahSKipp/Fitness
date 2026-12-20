-- Migration 0003: Social (friends, posts, likes, comments), Health Connect daily sync,
-- server-wide admin AI settings, customizable dashboard layout, admin flag, and exercise media URLs.

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "username" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "bio" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_admin" boolean NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "dashboard_layout" jsonb;

UPDATE "users"
SET "username" = COALESCE(
  NULLIF(regexp_replace(lower(split_part("email", '@', 1)), '[^a-z0-9_]', '', 'g'), ''),
  'athlete'
) || '_' || substr("id"::text, 1, 4)
WHERE "username" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "users_username_lower_uq"
  ON "users" (lower("username"))
  WHERE "username" IS NOT NULL;

UPDATE "users"
SET "is_admin" = true
WHERE "id" = (SELECT "id" FROM "users" ORDER BY "created_at" ASC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE "is_admin" = true);

ALTER TABLE "exercises" ADD COLUMN IF NOT EXISTS "image_urls" text[] NOT NULL DEFAULT '{}'::text[];

CREATE TABLE IF NOT EXISTS "server_settings" (
  "key" text PRIMARY KEY NOT NULL,
  "value" jsonb NOT NULL,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "health_connect_daily" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "recorded_date" date NOT NULL,
  "steps" integer NOT NULL DEFAULT 0,
  "active_calories_kcal" double precision NOT NULL DEFAULT 0,
  "total_calories_kcal" double precision NOT NULL DEFAULT 0,
  "sleep_minutes" integer NOT NULL DEFAULT 0,
  "resting_heart_rate_bpm" integer,
  "distance_meters" double precision NOT NULL DEFAULT 0,
  "source" text NOT NULL DEFAULT 'health_connect',
  "synced_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "health_connect_daily_user_date_uq"
  ON "health_connect_daily" ("user_id", "recorded_date");

CREATE TABLE IF NOT EXISTS "friendships" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "requester_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "addressee_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" text NOT NULL DEFAULT 'pending',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "friendships_pair_uq"
  ON "friendships" ("requester_id", "addressee_id");
CREATE INDEX IF NOT EXISTS "friendships_addressee_idx"
  ON "friendships" ("addressee_id");

CREATE TABLE IF NOT EXISTS "workout_posts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "workout_id" uuid REFERENCES "workouts"("id") ON DELETE SET NULL,
  "title" text NOT NULL,
  "caption" text,
  "photo_url" text,
  "visibility" text NOT NULL DEFAULT 'friends',
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "workout_posts_user_created_idx"
  ON "workout_posts" ("user_id", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "workout_posts_workout_uq"
  ON "workout_posts" ("workout_id")
  WHERE "workout_id" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "post_likes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "post_id" uuid NOT NULL REFERENCES "workout_posts"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS "post_likes_post_user_uq"
  ON "post_likes" ("post_id", "user_id");

CREATE TABLE IF NOT EXISTS "post_comments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "post_id" uuid NOT NULL REFERENCES "workout_posts"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "content" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "post_comments_post_created_idx"
  ON "post_comments" ("post_id", "created_at");
