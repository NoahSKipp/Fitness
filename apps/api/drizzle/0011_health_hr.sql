ALTER TABLE "health_connect_daily" ADD COLUMN IF NOT EXISTS "avg_heart_rate_bpm" integer;--> statement-breakpoint
ALTER TABLE "health_connect_daily" ADD COLUMN IF NOT EXISTS "max_heart_rate_bpm" integer;
