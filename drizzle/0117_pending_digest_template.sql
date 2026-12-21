INSERT INTO "mail_templates" ("key", "locale", "variant", "category", "audience", "edit_permissions", "topic", "prefix", "subject", "body", "headers_mode") VALUES
('pending-digest', 'de', 'system', 'account', 'member', ARRAY['system:admin']::"permission"[], NULL, '[{{org.name}}]', $s${{totalText}}$s$, $b$Hallo {{recipient.name}},

in {{org.name}} warten offene Punkte auf dich:

{{sections}}

{{#orgNotice}}{{orgNotice}}

{{/orgNotice}}Alle Details findest du nach der Anmeldung:
{{org.url}}

Diese Erinnerung kannst du in deinem Konto einstellen:
{{account.url}}

Mit einem Klick abbestellen:
{{unsubscribeUrl}}$b$, 'fixed')
ON CONFLICT DO NOTHING;
