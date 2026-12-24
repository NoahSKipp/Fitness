ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "google_subject" text;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_google_subject_uq" ON "users" USING btree ("google_subject");
