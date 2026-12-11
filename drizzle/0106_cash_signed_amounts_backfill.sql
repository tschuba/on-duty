-- Backlog 196: Das Vorzeichen wandert von cash_entries.direction an die Positionen.
-- Ausgaben werden negativ; total ist danach der vorzeichenbehaftete Saldo.
UPDATE "cash_entry_items" i SET "amount" = -i."amount"
FROM "cash_entries" e WHERE e."id" = i."entry_id" AND e."direction" = 'expense';--> statement-breakpoint
UPDATE "cash_entries" SET "total" = -"total" WHERE "direction" = 'expense';
