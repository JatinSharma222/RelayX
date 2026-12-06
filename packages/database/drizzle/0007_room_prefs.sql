CREATE TABLE IF NOT EXISTS "room_prefs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"channel_id" text,
	"conversation_id" text,
	"pinned_at" timestamp with time zone,
	"muted" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_prefs_target_check" CHECK (("room_prefs"."channel_id" IS NOT NULL AND "room_prefs"."conversation_id" IS NULL) OR ("room_prefs"."channel_id" IS NULL AND "room_prefs"."conversation_id" IS NOT NULL))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_prefs" ADD CONSTRAINT "room_prefs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_prefs" ADD CONSTRAINT "room_prefs_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "room_prefs" ADD CONSTRAINT "room_prefs_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "room_prefs_user_channel_idx" ON "room_prefs" USING btree ("user_id","channel_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "room_prefs_user_conversation_idx" ON "room_prefs" USING btree ("user_id","conversation_id");