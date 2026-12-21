import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { accounts, users } from "../db/schema/index.js";
import { logger } from "./logger.js";
import { sendMail } from "./mail.js";
import { buildVars } from "./mail-templates.js";
import { adminRecipients } from "./registration.js";

// Keeps on-duty's copy of the provider identity (users.email, accounts) in step with the OIDC provider (Zitadel).
// The provider is the source of truth for the address; on-duty never overwrites the display name.
export const OIDC_PROVIDER_ID = "oidc";

export type EmailSyncResult =
  | "unchanged"
  | "updated"
  | "pending" // taken over later (e.g. not verified yet)
  | "conflict"; // address belongs to another on-duty user

async function notifyAdmins(
  user: { name: string; email: string },
  conflictText: string,
): Promise<void> {
  const recipients = await adminRecipients();
  await Promise.all(
    recipients.map((to) =>
      sendMail({
        key: "account-conflict",
        to,
        vars: buildVars(
          "account-conflict",
          { userName: user.name, userEmail: user.email, conflictText },
          [],
        ),
      }).catch((err) => logger.warn({ err }, "[account-sync] admin mail failed")),
    ),
  );
}

// Applies an address reported by the provider to the on-duty user behind `zitadelId`.
// `verified=false` only remembers the address (pending_email); it never reaches users.email unverified.
export async function syncEmail(
  zitadelId: string,
  rawEmail: string,
  verified: boolean,
): Promise<EmailSyncResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return "unchanged";
  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      pendingEmail: users.pendingEmail,
    })
    .from(accounts)
    .innerJoin(users, eq(users.id, accounts.userId))
    .where(and(eq(accounts.providerId, OIDC_PROVIDER_ID), eq(accounts.accountId, zitadelId)));
  if (!row) return "unchanged";

  if (email === row.email.toLowerCase()) {
    if (row.pendingEmail !== null)
      await db.update(users).set({ pendingEmail: null }).where(eq(users.id, row.id));
    return "unchanged";
  }

  if (!verified) {
    if (row.pendingEmail !== email)
      await db
        .update(users)
        .set({ pendingEmail: email, updatedAt: new Date() })
        .where(eq(users.id, row.id));
    return "pending";
  }

  const [taken] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(sql`lower(${users.email}) = ${email}`, ne(users.id, row.id)));
  if (taken) return markConflict(row, email);

  try {
    await db
      .update(users)
      .set({ email, pendingEmail: null, updatedAt: new Date() })
      .where(eq(users.id, row.id));
    return "updated";
  } catch (err) {
    // Lost a race against the unique constraint on users.email.
    logger.warn({ err, userId: row.id }, "[account-sync] email update failed");
    return markConflict(row, email);
  }
}

async function markConflict(
  row: { id: string; name: string; email: string; pendingEmail: string | null },
  email: string,
): Promise<EmailSyncResult> {
  logger.warn({ userId: row.id }, "[account-sync] address already used by another user");
  if (row.pendingEmail !== email) {
    await db
      .update(users)
      .set({ pendingEmail: email, updatedAt: new Date() })
      .where(eq(users.id, row.id));
    await notifyAdmins(
      row,
      `Im Anmeldedienst wurde die Adresse ${email} bestätigt, sie wird in on-duty aber bereits von einem anderen Benutzer verwendet. Die bisherige Adresse bleibt bestehen.`,
    );
  }
  return "conflict";
}

// One-account rule: an on-duty user may be linked to at most one identity at the provider.
// Returns true when linking `zitadelId` to `userId` would be a second, different identity.
export async function hasOtherIdentity(userId: string, zitadelId: string): Promise<boolean> {
  const [other] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, userId),
        eq(accounts.providerId, OIDC_PROVIDER_ID),
        ne(accounts.accountId, zitadelId),
      ),
    );
  return Boolean(other);
}

// Reports a rejected second identity to the admins.
export async function reportSecondIdentity(userId: string): Promise<void> {
  const [u] = await db
    .select({ name: users.name, email: users.email })
    .from(users)
    .where(eq(users.id, userId));
  if (!u) return;
  logger.warn({ userId }, "[account-sync] second provider identity rejected");
  await notifyAdmins(
    u,
    "Jemand hat sich mit einem anderen Anmeldekonto angemeldet, dessen verifizierte Adresse zu diesem Benutzer gehört. Die Anmeldung wurde abgelehnt. Wenn das Konto im Anmeldedienst neu angelegt wurde, bitte die alte Verknüpfung in der Benutzerverwaltung lösen.",
  );
}

// Fallback for setups without the webhook (or after a lost webhook call): at every login the account row is refreshed
// with the provider's tokens. The ID token is already verified by better-auth; we only read its email claims.
export function emailClaims(idToken: string | null | undefined): {
  email: string;
  verified: boolean;
} | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"),
    );
    if (typeof payload.email !== "string" || !payload.email) return null;
    const v = payload.email_verified;
    return { email: payload.email, verified: v === true || v === "true" };
  } catch {
    return null;
  }
}

export async function syncEmailFromLogin(account: {
  providerId: string;
  accountId: string;
  idToken?: string | null;
}): Promise<void> {
  if (account.providerId !== OIDC_PROVIDER_ID) return;
  const claims = emailClaims(account.idToken);
  if (!claims) return;
  try {
    await syncEmail(account.accountId, claims.email, claims.verified);
  } catch (err) {
    // Never block a login because the address could not be synchronised.
    logger.warn({ err }, "[account-sync] login email sync failed");
  }
}
