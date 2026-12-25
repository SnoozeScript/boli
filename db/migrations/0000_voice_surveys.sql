CREATE TYPE "public"."survey_language" AS ENUM('English', 'Hindi', 'Tamil', 'Telugu', 'Bengali', 'Marathi', 'Gujarati', 'Kannada', 'Malayalam', 'Punjabi', 'Odia', 'Assamese');--> statement-breakpoint
CREATE TYPE "public"."call_mode" AS ENUM('practice', 'phone');--> statement-breakpoint
CREATE TYPE "public"."call_status" AS ENUM('pending', 'submitted', 'unknown', 'connected', 'no_answer', 'busy', 'failed');--> statement-breakpoint
CREATE TABLE "calls" (
	"id" uuid PRIMARY KEY NOT NULL,
	"survey_id" uuid NOT NULL,
	"mode" "call_mode" NOT NULL,
	"status" "call_status" NOT NULL,
	"attempt_id" text,
	"callback_hash" text,
	"answers" text[],
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "calls_attempt_id_unique" UNIQUE("attempt_id"),
	CONSTRAINT "calls_callback_hash_unique" UNIQUE("callback_hash")
);
--> statement-breakpoint
CREATE TABLE "surveys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"language" "survey_language" NOT NULL,
	"questions" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_count" CHECK (cardinality("surveys"."questions") between 1 and 10)
);
--> statement-breakpoint
ALTER TABLE "calls" ADD CONSTRAINT "calls_survey_id_surveys_id_fk" FOREIGN KEY ("survey_id") REFERENCES "public"."surveys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calls_by_survey" ON "calls" USING btree ("survey_id","created_at" DESC NULLS LAST);