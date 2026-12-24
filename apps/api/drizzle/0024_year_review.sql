ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "year" integer;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "notifications_user_year_uq" ON "notifications" USING btree ("user_id","year");
