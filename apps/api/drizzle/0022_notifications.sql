CREATE TABLE IF NOT EXISTS "notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "actor_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "type" text NOT NULL,
  "post_id" uuid REFERENCES "workout_posts"("id") ON DELETE cascade,
  "friendship_id" uuid REFERENCES "friendships"("id") ON DELETE cascade,
  "like_id" uuid REFERENCES "post_likes"("id") ON DELETE cascade,
  "comment_id" uuid REFERENCES "post_comments"("id") ON DELETE cascade,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "read_at" timestamp with time zone
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_created_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_friendship_idx" ON "notifications" USING btree ("friendship_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_like_idx" ON "notifications" USING btree ("like_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_comment_idx" ON "notifications" USING btree ("comment_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_post_idx" ON "notifications" USING btree ("post_id");
