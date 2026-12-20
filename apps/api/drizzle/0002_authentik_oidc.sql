ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "auth_provider" text DEFAULT 'local' NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "oidc_subject" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_provider_subject_uq" ON "users" USING btree ("auth_provider", "oidc_subject") WHERE "users"."oidc_subject" IS NOT NULL;
