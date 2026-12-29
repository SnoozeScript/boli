ALTER TABLE "dispatch_invitations" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "dispatch_invitations" ADD COLUMN "retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dispatch_invitations" ADD COLUMN "retry_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dispatch_jobs" ADD COLUMN "max_retries" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "dispatch_jobs" ADD COLUMN "retry_minutes" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "dispatch_jobs" ADD COLUMN "retry_of" uuid;--> statement-breakpoint
CREATE INDEX "dispatch_retry_due" ON "dispatch_invitations" USING btree ("retry_at");--> statement-breakpoint
CREATE INDEX "dispatch_series" ON "dispatch_invitations" USING btree ("series_id");--> statement-breakpoint
ALTER TABLE "dispatch_jobs" ADD CONSTRAINT "dispatch_jobs_retry_of_unique" UNIQUE("retry_of");