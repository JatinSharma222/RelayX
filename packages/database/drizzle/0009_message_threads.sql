ALTER TABLE "messages" ADD COLUMN "thread_root_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "messages" ADD CONSTRAINT "messages_thread_root_id_messages_id_fk" FOREIGN KEY ("thread_root_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "messages_thread_created_idx" ON "messages" USING btree ("thread_root_id","created_at") WHERE "messages"."thread_root_id" IS NOT NULL;--> statement-breakpoint
-- Existing replies: follow each one up to the message that started the thread.
WITH RECURSIVE chain AS (
  SELECT "id", "id" AS "root_id" FROM "messages" WHERE "reply_to_id" IS NULL
  UNION ALL
  SELECT m."id", chain."root_id" FROM "messages" m JOIN chain ON m."reply_to_id" = chain."id"
)
UPDATE "messages" SET "thread_root_id" = chain."root_id"
FROM chain
WHERE "messages"."id" = chain."id" AND "messages"."reply_to_id" IS NOT NULL;
