UPDATE "user" SET "digest_frequency" = 'weekly' WHERE "digest_frequency" = 'off';
--> statement-breakpoint
INSERT INTO "app_settings" ("key", "value") VALUES ('digestEnabled', 'true')
ON CONFLICT ("key") DO UPDATE SET "value" = 'true';
