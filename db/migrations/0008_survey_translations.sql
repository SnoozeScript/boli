ALTER TABLE "calls" ADD COLUMN "survey_language" "survey_language";--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "survey_language" "survey_language";--> statement-breakpoint
ALTER TABLE "surveys" ADD COLUMN "translations" jsonb DEFAULT '[]'::jsonb NOT NULL;