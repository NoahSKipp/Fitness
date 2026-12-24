-- New accounts share nutrition with their followers; existing accounts keep what they have
ALTER TABLE "users" ALTER COLUMN "share_nutrition" SET DEFAULT true;
