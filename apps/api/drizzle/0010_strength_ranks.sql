ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sex" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "profile_badges" jsonb DEFAULT '[]'::jsonb NOT NULL;
