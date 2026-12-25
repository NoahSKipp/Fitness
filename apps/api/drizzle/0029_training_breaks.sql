CREATE TABLE IF NOT EXISTS "training_breaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"start_date" date NOT NULL,
	"end_date" date,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_breaks_user_idx" ON "training_breaks" ("user_id","start_date");--> statement-breakpoint
ALTER TABLE "workout_posts" ADD COLUMN IF NOT EXISTS "break_id" uuid REFERENCES "training_breaks"("id") ON DELETE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "workout_posts_break_uq" ON "workout_posts" ("break_id") WHERE "break_id" IS NOT NULL;
