CREATE TABLE "trainings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"organizer" text,
	"notes" text,
	"archived" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "training_records" ADD COLUMN "training_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "trainings_title_lower_uq" ON "trainings" USING btree (lower("title"));--> statement-breakpoint
ALTER TABLE "training_records" ADD CONSTRAINT "training_records_training_id_trainings_id_fk" FOREIGN KEY ("training_id") REFERENCES "public"."trainings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_records_training_id_idx" ON "training_records" USING btree ("training_id");