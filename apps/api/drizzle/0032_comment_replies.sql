ALTER TABLE "post_comments" ADD COLUMN IF NOT EXISTS "parent_id" uuid REFERENCES "post_comments"("id") ON DELETE cascade;--> statement-breakpoint
ALTER TABLE "post_comments" ADD COLUMN IF NOT EXISTS "reply_to_id" uuid REFERENCES "post_comments"("id") ON DELETE set null;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "post_comments_parent_idx" ON "post_comments" ("parent_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "post_comments_reply_to_idx" ON "post_comments" ("reply_to_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "comment_likes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"comment_id" uuid NOT NULL REFERENCES "post_comments"("id") ON DELETE cascade,
	"user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "comment_likes_uq" ON "comment_likes" ("comment_id","user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "comment_likes_user_idx" ON "comment_likes" ("user_id");--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "comment_like_id" uuid REFERENCES "comment_likes"("id") ON DELETE cascade;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_comment_like_idx" ON "notifications" ("comment_like_id");
