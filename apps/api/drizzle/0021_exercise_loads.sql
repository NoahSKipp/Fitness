CREATE TABLE IF NOT EXISTS "user_exercise_loads" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL,
  "exercise_id" uuid NOT NULL,
  "start_weight_kg" numeric(8, 3) NOT NULL,
  "plate_sides" smallint DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_exercise_loads_uq" ON "user_exercise_loads" USING btree ("user_id","exercise_id");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_exercise_loads" ADD CONSTRAINT "user_exercise_loads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user_exercise_loads" ADD CONSTRAINT "user_exercise_loads_exercise_id_exercises_id_fk" FOREIGN KEY ("exercise_id") REFERENCES "public"."exercises"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
