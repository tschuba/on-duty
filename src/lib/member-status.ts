import { env } from "../env.js";
import { deriveMemberStatus, explainMemberStatus, type MemberStatus } from "./status.js";

type Assignments = Parameters<typeof deriveMemberStatus>[1];
type Dates = { exitDate: string | null; deathDate: string | null };

/**
 * Status eines Mitglieds mit den Altersgrenzen aus der Umgebung.
 * `birthDate` ist in `persons` nullable (reine Spender haben keines) und auch bei Mitgliedern optional
 * (manchmal unbekannt). Ohne Datum gilt das Mitglied als Erwachsener unter der Altersgrenze, siehe
 * explainMemberStatus.
 */
export function memberStatus(
  member: Dates,
  birthDate: string | null | undefined,
  assignments: Assignments,
): MemberStatus {
  return explainMember(member, birthDate, assignments).status;
}

export function explainMember(
  member: Dates,
  birthDate: string | null | undefined,
  assignments: Assignments,
) {
  return explainMemberStatus(
    { exitDate: member.exitDate, deathDate: member.deathDate, birthDate: birthDate ?? null },
    assignments,
    env.CHILDREN_AGE_LIMIT,
    env.YOUTH_AGE_LIMIT,
    env.ACTIVE_AGE_LIMIT,
  );
}
