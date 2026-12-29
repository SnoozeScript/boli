ALTER TABLE "call_media" ADD COLUMN "captured_count" integer;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "confirmed_at" timestamp with time zone;