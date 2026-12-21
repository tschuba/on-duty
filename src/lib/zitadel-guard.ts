import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { accounts, users } from "../db/schema/index.js";
import { OIDC_PROVIDER_ID } from "./account-sync.js";

// Zitadel Actions v2 "request" guard: called by Zitadel BEFORE an API call that sets an email address is processed.
// Rejecting here keeps the address in Zitadel and on-duty from drifting apart (users.email is unique in on-duty).
// Payload: { fullMethod, userID (caller), request: { ...gRPC message as JSON } }.
export const GUARDED_METHODS = [
  "/zitadel.user.v2.UserService/SetEmail",
  "/zitadel.user.v2.UserService/UpdateUser",
  "/zitadel.user.v2.UserService/UpdateHumanUser",
  "/zitadel.management.v1.ManagementService/UpdateHumanEmail",
  "/zitadel.auth.v1.AuthService/SetMyEmail",
] as const;

export type GuardPayload = {
  fullMethod?: string;
  userID?: string;
  request?: Record<string, any>;
};

export type GuardResult = { allow: true } | { allow: false; message: string };

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

// The address and target user sit in different places per method; protojson uses camelCase.
export function extractEmailChange(p: GuardPayload): { zitadelId?: string; email?: string } {
  const r = p.request ?? {};
  const email =
    str(r.email) ??
    str(r.email?.email) ??
    str(r.human?.email?.email) ??
    str(r.profile?.email) ??
    undefined;
  // SetMyEmail changes the caller's own address; everything else names the user.
  const zitadelId =
    str(r.userId) ??
    str(r.user_id) ??
    (p.fullMethod?.endsWith("/SetMyEmail") ? p.userID : undefined);
  return { zitadelId, email: email?.trim().toLowerCase() };
}

export const EMAIL_TAKEN_MESSAGE =
  "Diese E-Mail-Adresse wird in on-duty bereits von einem anderen Benutzer verwendet. Bitte wende dich an die Administratoren.";

export async function checkEmailChange(p: GuardPayload): Promise<GuardResult> {
  if (!p.fullMethod || !(GUARDED_METHODS as readonly string[]).includes(p.fullMethod))
    return { allow: true };
  const { zitadelId, email } = extractEmailChange(p);
  if (!email) return { allow: true }; // the call does not touch the address

  const [own] = zitadelId
    ? await db
        .select({ id: accounts.userId })
        .from(accounts)
        .where(and(eq(accounts.providerId, OIDC_PROVIDER_ID), eq(accounts.accountId, zitadelId)))
    : [];
  const [taken] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      own
        ? and(sql`lower(${users.email}) = ${email}`, ne(users.id, own.id))
        : sql`lower(${users.email}) = ${email}`,
    );
  if (!taken) return { allow: true };

  // Not yet linked: an on-duty user that nobody has claimed (created by an admin, waiting for the first login) is
  // fair game — that is how the first login links it. One that already belongs to another identity is not.
  if (!own) {
    const [linked] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, taken.id), eq(accounts.providerId, OIDC_PROVIDER_ID)));
    if (!linked) return { allow: true };
  }
  return { allow: false, message: EMAIL_TAKEN_MESSAGE };
}
