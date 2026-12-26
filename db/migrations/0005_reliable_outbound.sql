CREATE TABLE "results_inbox" (
	"fingerprint" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"attempt_id" text NOT NULL,
	"campaign_id" uuid,
	"cohort_id" text,
	"disposition" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"scope" text PRIMARY KEY NOT NULL,
	"cursor" timestamp with time zone,
	"rescan" timestamp with time zone,
	"lease" uuid,
	"next_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dispatch_invitations" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"job_id" uuid NOT NULL,
	"phone_hash" text NOT NULL,
	"encrypted_phone" text
);
--> statement-breakpoint
CREATE TABLE "dispatch_jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"owner_id" text NOT NULL,
	"survey_id" uuid NOT NULL,
	"app_id" text NOT NULL,
	"agent_version" integer NOT NULL,
	"binding" text NOT NULL,
	"turn_tools" boolean NOT NULL,
	"participation_field_id" text,
	"approval" text NOT NULL,
	"approved_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"budget_day" text NOT NULL,
	"recipients" integer NOT NULL,
	"phase" text NOT NULL,
	"state" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"lease_id" uuid,
	"lease_until" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"provider_attempt_id" text,
	"reason" text,
	"import_status" text,
	"rejected_records" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dispatch_suppressions" (
	"owner_id" text NOT NULL,
	"phone_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dispatch_suppressions_owner_id_phone_hash_pk" PRIMARY KEY("owner_id","phone_hash")
);
--> statement-breakpoint
CREATE TABLE "turn_events" (
	"run_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"request_digest" text NOT NULL,
	"decision" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "turn_events_run_id_revision_pk" PRIMARY KEY("run_id","revision")
);
--> statement-breakpoint
CREATE TABLE "turn_sessions" (
	"run_id" uuid PRIMARY KEY NOT NULL,
	"survey_id" uuid,
	"mode" text NOT NULL,
	"interaction_id" text,
	"form" jsonb NOT NULL,
	"state" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "run_id" uuid;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "agent_version" integer;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "interaction_id" text;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "completion" text;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "quality" text;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "participation" text;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "spoken_language" text;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "duration_seconds" integer;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "user_speech" boolean;--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "reconciled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "agent_version" integer;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "signed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "dispatch_invitations" ADD CONSTRAINT "dispatch_invitations_job_id_dispatch_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."dispatch_jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_events" ADD CONSTRAINT "turn_events_run_id_turn_sessions_run_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."turn_sessions"("run_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "result_by_attempt" ON "results_inbox" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "result_by_receipt" ON "results_inbox" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "dispatch_by_job" ON "dispatch_invitations" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "dispatch_by_phone" ON "dispatch_invitations" USING btree ("phone_hash","job_id");--> statement-breakpoint
CREATE INDEX "dispatch_eligible" ON "dispatch_jobs" USING btree ("state","due_at");--> statement-breakpoint
CREATE INDEX "dispatch_lease" ON "dispatch_jobs" USING btree ("state","lease_until");--> statement-breakpoint
CREATE INDEX "dispatch_budget" ON "dispatch_jobs" USING btree ("budget_day");--> statement-breakpoint
CREATE INDEX "turn_sessions_expiry" ON "turn_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "calls_by_campaign" ON "calls" USING btree ("campaign_id");--> statement-breakpoint
CREATE INDEX "calls_by_invitation" ON "calls" USING btree ("run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "one_response_per_run" ON "calls" USING btree ("run_id") WHERE "calls"."quality" in ('partial','complete');