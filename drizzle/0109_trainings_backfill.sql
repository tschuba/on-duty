INSERT INTO "trainings" ("title")
SELECT DISTINCT ON (lower(btrim("title"))) btrim("title")
FROM "training_records"
ORDER BY lower(btrim("title")), "completed_at" DESC NULLS LAST;--> statement-breakpoint
UPDATE "training_records" r SET "training_id" = t."id"
FROM "trainings" t WHERE lower(t."title") = lower(btrim(r."title"));
