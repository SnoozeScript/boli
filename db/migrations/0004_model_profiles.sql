CREATE TABLE "model_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"provider" text NOT NULL,
	"base_url" text NOT NULL,
	"model" text NOT NULL,
	"encrypted_key" text NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"speech" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speech_requires_sarvam" CHECK (NOT "model_profiles"."speech" OR "model_profiles"."provider" = 'sarvam')
);
--> statement-breakpoint
ALTER TABLE "model_profiles" ADD CONSTRAINT "model_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "model_profiles_user" ON "model_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "model_profiles_active" ON "model_profiles" USING btree ("user_id") WHERE "model_profiles"."active";--> statement-breakpoint
CREATE UNIQUE INDEX "model_profiles_speech" ON "model_profiles" USING btree ("user_id") WHERE "model_profiles"."speech";