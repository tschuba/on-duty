-- Bestandszeilen haben durch die neue Spalte "now()" bekommen und würden sonst alle als neu gelten.
-- Ersatzwert: Terminbeginn bzw. Spendendatum, höchstens "jetzt". Gilt nur für Zeilen, die bei dieser Migration entstanden sind.
UPDATE "events" SET "created_at" = LEAST("starts_at", now());--> statement-breakpoint
UPDATE "donations" SET "created_at" = LEAST("date"::timestamptz, now());
