ALTER TABLE "cash_tags" ALTER COLUMN "direction" DROP NOT NULL;--> statement-breakpoint
UPDATE "cash_tags" SET "direction" = NULL WHERE "direction" = 'both' OR "meaning" = 'opening';--> statement-breakpoint
ALTER TABLE "cash_tags" ALTER COLUMN "direction" SET DATA TYPE text;--> statement-breakpoint
DROP TYPE "public"."cash_tag_direction";--> statement-breakpoint
CREATE TYPE "public"."cash_tag_direction" AS ENUM('income', 'expense');--> statement-breakpoint
ALTER TABLE "cash_tags" ALTER COLUMN "direction" SET DATA TYPE "public"."cash_tag_direction" USING "direction"::"public"."cash_tag_direction";
