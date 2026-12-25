ALTER TYPE "public"."survey_language" ADD VALUE 'Bodo';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Dogri';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Konkani';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Kashmiri';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Maithili';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Manipuri';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Nepali';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Sanskrit';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Santali';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Sindhi';--> statement-breakpoint
ALTER TYPE "public"."survey_language" ADD VALUE 'Urdu';--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"survey_id" uuid NOT NULL,
	"name" text NOT NULL,
	"provider_id" text,
	"cohort_id" text,
	"callback_hash" text NOT NULL,
	"status" text NOT NULL,
	"recipients" integer NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaigns_provider_id_unique" UNIQUE("provider_id"),
	CONSTRAINT "campaigns_callback_hash_unique" UNIQUE("callback_hash")
);
--> statement-breakpoint
ALTER TABLE "calls" ADD COLUMN "campaign_id" uuid;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_survey_id_surveys_id_fk" FOREIGN KEY ("survey_id") REFERENCES "public"."surveys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;