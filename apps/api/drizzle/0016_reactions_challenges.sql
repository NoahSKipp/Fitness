ALTER TABLE "post_likes" ADD COLUMN IF NOT EXISTS "reaction" text DEFAULT 'like' NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "challenges" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "metric" text NOT NULL,
  "start_date" text NOT NULL,
  "end_date" text NOT NULL,
  "invite_code" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "challenges_invite_code_uq" ON "challenges" ("invite_code");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "challenge_members" (
  "challenge_id" uuid NOT NULL REFERENCES "challenges"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "joined_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "challenge_members_uq" ON "challenge_members" ("challenge_id","user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "challenge_members_user_idx" ON "challenge_members" ("user_id");
