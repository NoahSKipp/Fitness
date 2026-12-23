ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "hevy_workout_id" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "hevy_sync_status" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "hevy_sync_error" text;--> statement-breakpoint
ALTER TABLE "workouts" ADD COLUMN IF NOT EXISTS "hevy_synced_at" timestamp with time zone;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_hevy_settings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "enabled" boolean DEFAULT false NOT NULL,
  "api_key_encrypted" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_hevy_settings_user_id_unique" UNIQUE("user_id")
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_hevy_settings" ADD CONSTRAINT "user_hevy_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
