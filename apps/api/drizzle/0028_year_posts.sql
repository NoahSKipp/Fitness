ALTER TABLE "workout_posts" ADD COLUMN IF NOT EXISTS "review_year" integer;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "post_photos" (
	"post_id" uuid NOT NULL REFERENCES "workout_posts"("id") ON DELETE cascade,
	"position" integer NOT NULL,
	"photo_url" text NOT NULL,
	CONSTRAINT "post_photos_pk" PRIMARY KEY("post_id","position")
);
