ALTER TABLE "user" ADD COLUMN "pending_email" text;--> statement-breakpoint
CREATE UNIQUE INDEX "account_provider_account_uq" ON "account" USING btree ("provider_id","account_id");