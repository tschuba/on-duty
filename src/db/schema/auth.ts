import { boolean, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/* v8 ignore start -- table schema declarations, no branching logic to unit-test */
// Better Auth standard schema — table names match Better Auth's defaults
export const users = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
  disabled: boolean("disabled").notNull().default(false),
  lastLoginAt: timestamp("last_login_at"),
  // Address the provider reports but on-duty could not take over yet (unverified, or already used by another user).
  pendingEmail: text("pending_email"),
  // Set when the admins were mailed about a conflict for pending_email; cleared whenever pending_email changes.
  conflictNotifiedAt: timestamp("conflict_notified_at"),
  // Erinnerungs-Mail zu offenen Punkten (src/lib/digest.ts): off | daily | weekly. Opt-in, daher Standard off.
  digestFrequency: text("digest_frequency").notNull().default("off"),
  // Zeitpunkt des zuletzt beanspruchten Versands; dient der atomaren Sperre gegen Doppelversand.
  lastDigestAt: timestamp("last_digest_at"),
});

export const sessions = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
});

export const accounts = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull(),
    updatedAt: timestamp("updated_at").notNull(),
  },
  (t) => [
    // One identity at the provider belongs to exactly one on-duty user.
    uniqueIndex("account_provider_account_uq").on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});
/* v8 ignore stop */
