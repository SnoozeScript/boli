ALTER TABLE "calls" ADD COLUMN "media_next_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "media_complete" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "media_error" text;--> statement-breakpoint
CREATE INDEX "calls_media_queue" ON "calls" USING btree ("media_next_at","created_at") WHERE "calls"."media_complete" = false and "calls"."interaction_id" is not null;