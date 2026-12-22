-- Friendships become directional follows (requester follows addressee).
-- Existing accepted friendships turn into mutual follows.
INSERT INTO "friendships" ("requester_id", "addressee_id", "status")
SELECT f."addressee_id", f."requester_id", 'accepted'
FROM "friendships" f
WHERE f."status" = 'accepted'
  AND NOT EXISTS (
    SELECT 1 FROM "friendships" r
    WHERE r."requester_id" = f."addressee_id" AND r."addressee_id" = f."requester_id"
  );
