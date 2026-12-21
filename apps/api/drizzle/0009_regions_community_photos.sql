ALTER TYPE "public"."food_source" ADD VALUE IF NOT EXISTS 'community';--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN IF NOT EXISTS "created_by" uuid;--> statement-breakpoint
ALTER TABLE "foods" ADD CONSTRAINT "foods_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "food_region" text DEFAULT 'world' NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "progress_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"taken_date" date NOT NULL,
	"pose" text DEFAULT 'front' NOT NULL,
	"weight_kg" double precision,
	"note" text,
	"image" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "progress_photos" ADD CONSTRAINT "progress_photos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "progress_photos_user_date_idx" ON "progress_photos" USING btree ("user_id","taken_date");
