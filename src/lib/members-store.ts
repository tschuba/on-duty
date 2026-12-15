import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { applications, memberRoleAssignments, members, persons } from "../db/schema/index.js";

type PersonFields = Omit<typeof persons.$inferInsert, "id">;
type BankFields = { iban: string | null; bic: string | null; accountHolder: string | null } | null;
type NewAssignment = {
  memberRoleId: string;
  from: string | null;
  to: string | null;
  note: string | null;
};

export type MemberDates = {
  entryDate: string;
  firstEntryDate: string | null;
  exitDate: string | null;
  deathDate: string | null;
};

export type CreateMemberInput = {
  person: PersonFields;
  dates: MemberDates;
  /** Bank data; `null` when the member row is reused (re-link) or the user may not write it. */
  bank: BankFields;
  assignments: NewAssignment[];
  /** Existing person to attach the new member to (e.g. donor or applicant). */
  personId?: string;
  /** Re-link: reuse this archived/active member row instead of inserting one. */
  link?: { memberId: string; personId: string };
  /** Application to mark as approved in the same transaction. */
  approve?: { applicationId: string; reviewerId: string };
};

/** Creates (or re-links) a member with its assignments and optionally approves an application, atomically. */
export async function createMember(input: CreateMemberInput): Promise<{ id: string }> {
  const { person, dates, bank, assignments, link, approve } = input;
  return db.transaction(async (tx) => {
    let memberId: string;

    if (link) {
      await tx.update(persons).set(person).where(eq(persons.id, link.personId));
      await tx.update(members).set(dates).where(eq(members.id, link.memberId));
      memberId = link.memberId;
    } else {
      let pid = input.personId;
      if (pid) {
        await tx.update(persons).set(person).where(eq(persons.id, pid));
      } else {
        const [created] = await tx.insert(persons).values(person).returning();
        pid = created.id;
      }
      const [m] = await tx
        .insert(members)
        .values({ personId: pid, ...dates, ...bank })
        .returning();
      memberId = m.id;
    }

    for (const a of assignments) {
      await tx.insert(memberRoleAssignments).values({ memberId, ...a });
    }

    // Guarded by status="open" so a double-submit (e.g. two tabs) can't re-approve
    // an application that already went through this once.
    if (approve) {
      await tx
        .update(applications)
        .set({ status: "approved", reviewedAt: new Date(), reviewedBy: approve.reviewerId })
        .where(and(eq(applications.id, approve.applicationId), eq(applications.status, "open")));
    }

    return { id: memberId };
  });
}

export type UpdateMemberInput = {
  memberId: string;
  personId: string;
  person: PersonFields;
  dates: MemberDates;
  /** Bank data; `null` leaves the bank columns untouched. */
  bank: BankFields;
  /** Member already had an exit or death date before this save (assignments are then not re-closed). */
  wasArchived: boolean;
  /** Reopen assignments that were auto-closed on archiving. */
  reopenAutoClosed: boolean;
};

/** Updates person + member; closes open assignments on archiving, optionally reopens them on reactivation. */
export async function updateMember(input: UpdateMemberInput): Promise<void> {
  const { memberId, personId, person, dates, bank, wasArchived, reopenAutoClosed } = input;
  await db.transaction(async (tx) => {
    await tx.update(persons).set(person).where(eq(persons.id, personId));
    await tx
      .update(members)
      .set({ ...dates, ...bank })
      .where(eq(members.id, memberId));

    const closeAt = dates.exitDate || dates.deathDate;
    if (closeAt && !wasArchived) {
      await tx
        .update(memberRoleAssignments)
        .set({ to: closeAt, autoClosed: true })
        .where(eq(memberRoleAssignments.memberId, memberId));
    }

    if (reopenAutoClosed) {
      await tx
        .update(memberRoleAssignments)
        .set({ to: null, autoClosed: false })
        .where(eq(memberRoleAssignments.memberId, memberId));
    }
  });
}
