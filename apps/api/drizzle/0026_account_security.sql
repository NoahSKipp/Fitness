ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "session_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "food_favorites" (
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"food_id" uuid NOT NULL REFERENCES "foods"("id") ON DELETE cascade,
	CONSTRAINT "food_favorites_pk" PRIMARY KEY("user_id","food_id")
);--> statement-breakpoint
INSERT INTO "food_favorites" ("user_id","food_id")
SELECT u."id", f."id" FROM "foods" f CROSS JOIN "users" u
WHERE f."is_favorite" AND f."user_id" IS NULL
	AND ((SELECT count(*) FROM "users") = 1
		OR EXISTS (SELECT 1 FROM "nutrition_logs" n WHERE n."user_id" = u."id" AND n."food_id" = f."id"))
ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "foods" SET "is_favorite" = false WHERE "is_favorite" AND "user_id" IS NULL;
