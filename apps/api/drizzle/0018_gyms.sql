ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "gym_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "gyms" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "default_gym" text;
