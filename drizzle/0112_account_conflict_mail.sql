INSERT INTO "mail_templates" ("key", "locale", "variant", "category", "audience", "edit_permissions", "topic", "prefix", "subject", "body", "headers_mode") VALUES
('account-conflict', 'de', 'system', 'registration', 'staff', ARRAY['system:admin']::"permission"[], NULL, '[{{org.name}}|{{type}}]', $s$Anmeldedaten stimmen nicht überein: {{user.name}}$s$, $b${{conflict.text}}

Benutzer: {{user.name}} ({{user.email}})

Prüfen und beheben unter:
{{admin.url}}$b$, 'fixed')
ON CONFLICT DO NOTHING;
