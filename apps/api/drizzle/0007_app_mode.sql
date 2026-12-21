ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "app_mode" text DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "onboarding_done" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "users" SET "onboarding_done" = true;
