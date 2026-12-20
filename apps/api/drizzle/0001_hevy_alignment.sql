ALTER TYPE "public"."set_type" RENAME VALUE 'drop' TO 'dropset';
--> statement-breakpoint
ALTER TYPE "public"."equipment_type" RENAME VALUE 'bands' TO 'band';
--> statement-breakpoint
ALTER TYPE "public"."equipment_type" ADD VALUE IF NOT EXISTS 'weighted';
--> statement-breakpoint
ALTER TABLE "workouts" RENAME COLUMN "name" TO "title";
--> statement-breakpoint
ALTER TABLE "workouts" RENAME COLUMN "notes" TO "description";
--> statement-breakpoint
ALTER TABLE "workouts" RENAME COLUMN "started_at" TO "start_time";
--> statement-breakpoint
ALTER TABLE "workouts" RENAME COLUMN "completed_at" TO "end_time";
--> statement-breakpoint
DROP INDEX IF EXISTS "workouts_user_started_idx";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workouts_user_start_time_idx" ON "workouts" USING btree ("user_id","start_time");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workouts_user_start_title_idx" ON "workouts" USING btree ("user_id","start_time","title");
--> statement-breakpoint
ALTER TABLE "routine_exercises" RENAME COLUMN "sort_order" TO "order_index";
--> statement-breakpoint
ALTER TABLE "routine_exercises" RENAME COLUMN "rest_timer_seconds" TO "rest_seconds";
--> statement-breakpoint
ALTER TABLE "routine_exercises" ALTER COLUMN "rest_seconds" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "routine_exercises" ALTER COLUMN "rest_seconds" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "workout_exercises" RENAME COLUMN "sort_order" TO "order_index";
--> statement-breakpoint
ALTER TABLE "workout_exercises" RENAME COLUMN "rest_timer_seconds" TO "rest_seconds";
--> statement-breakpoint
ALTER TABLE "workout_exercises" ALTER COLUMN "rest_seconds" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "workout_exercises" ALTER COLUMN "rest_seconds" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "routine_sets" RENAME COLUMN "set_number" TO "set_index";
--> statement-breakpoint
UPDATE "routine_sets" SET "set_index" = GREATEST(0, "set_index" - 1);
--> statement-breakpoint
ALTER TABLE "routine_sets" RENAME COLUMN "target_distance_meters" TO "target_distance_km";
--> statement-breakpoint
ALTER TABLE "routine_sets" ALTER COLUMN "target_distance_km" TYPE numeric(9, 3) USING CASE WHEN "target_distance_km" IS NULL THEN NULL ELSE ROUND(("target_distance_km" / 1000.0)::numeric, 3) END;
--> statement-breakpoint
ALTER TABLE "routine_sets" ALTER COLUMN "target_weight_kg" TYPE numeric(8, 3) USING CASE WHEN "target_weight_kg" IS NULL THEN NULL ELSE ROUND("target_weight_kg"::numeric, 3) END;
--> statement-breakpoint
ALTER TABLE "routine_sets" ALTER COLUMN "target_rpe" TYPE numeric(3, 1) USING CASE WHEN "target_rpe" IS NULL THEN NULL ELSE ROUND("target_rpe"::numeric, 1) END;
--> statement-breakpoint
ALTER TABLE "workout_sets" RENAME COLUMN "set_number" TO "set_index";
--> statement-breakpoint
UPDATE "workout_sets" SET "set_index" = GREATEST(0, "set_index" - 1);
--> statement-breakpoint
ALTER TABLE "workout_sets" RENAME COLUMN "distance_meters" TO "distance_km";
--> statement-breakpoint
ALTER TABLE "workout_sets" ALTER COLUMN "distance_km" TYPE numeric(9, 3) USING CASE WHEN "distance_km" IS NULL THEN NULL ELSE ROUND(("distance_km" / 1000.0)::numeric, 3) END;
--> statement-breakpoint
ALTER TABLE "workout_sets" ALTER COLUMN "weight_kg" TYPE numeric(8, 3) USING CASE WHEN "weight_kg" IS NULL THEN NULL ELSE ROUND("weight_kg"::numeric, 3) END;
--> statement-breakpoint
ALTER TABLE "workout_sets" ALTER COLUMN "rpe" TYPE numeric(3, 1) USING CASE WHEN "rpe" IS NULL THEN NULL ELSE ROUND("rpe"::numeric, 1) END;
