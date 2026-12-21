ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_private" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "avg_heart_rate_bpm" integer;
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "max_heart_rate_bpm" integer;
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "min_heart_rate_bpm" integer;
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "active_calories_kcal" integer;
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "wear_device_name" text;
--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "heart_rate_samples" jsonb;
