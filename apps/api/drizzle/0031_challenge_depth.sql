ALTER TABLE "challenges" ADD COLUMN IF NOT EXISTS "visibility" text DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "challenges" ADD COLUMN IF NOT EXISTS "exercise_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "challenges" ADD COLUMN IF NOT EXISTS "goal" double precision;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "challenges_public_idx" ON "challenges" ("end_date") WHERE "visibility" = 'public';--> statement-breakpoint
ALTER TABLE "challenge_members" ADD COLUMN IF NOT EXISTS "result_at" timestamp with time zone;--> statement-breakpoint
UPDATE "challenge_members" SET "result_at" = now() FROM "challenges" WHERE "challenges"."id" = "challenge_members"."challenge_id" AND "challenges"."end_date" < to_char(now(), 'YYYY-MM-DD');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "challenge_invites" (
	"challenge_id" uuid NOT NULL REFERENCES "challenges"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"inviter_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"declined_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "challenge_invites_uq" ON "challenge_invites" ("challenge_id","user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "challenge_invites_user_idx" ON "challenge_invites" ("user_id");--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "challenge_id" uuid REFERENCES "challenges"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "place" integer;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_challenge_idx" ON "notifications" ("challenge_id");
