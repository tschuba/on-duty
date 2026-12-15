import { db } from "../db/index.js";

/** Alle Mitglieder mit Person und Rollenzuordnungen (samt Rolle); Grundlage für die abgeleitete Mitgliedsstatus-Berechnung. */
export function loadMembersWithRelations() {
  return db.query.members.findMany({
    with: { person: true, assignments: { with: { role: true } } },
  });
}
