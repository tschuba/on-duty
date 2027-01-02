// Sentinel values protecting the built-in local-admin account (seeded in
// src/db/seed.ts) from deletion, permission removal, or login confusion.
export const LOCAL_ADMIN_ACCOUNT_ID = "admin";
export const LOCAL_ADMIN_EMAIL = "admin@localhost.invalid";

export const HTTP_STATUS = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  GONE: 410,
  UNPROCESSABLE_ENTITY: 422,
  INTERNAL_SERVER_ERROR: 500,
  TOO_MANY_REQUESTS: 429,
} as const;

export const SEARCH_DEBOUNCE_MS = 300;
// Zeitraum des Startseiten-Hinweises „E-Mails nicht versendet“ der Seite /mail/logs und des Digests.
export const MAIL_FAILED_DAYS = 7;

// Maximale Länge der Notiz einer Funktionszuweisung (inkl. Umbrüche, je 1 Zeichen).
export const ASSIGNMENT_NOTE_MAX_LENGTH = 200;
export const PUBLIC_DESCRIPTION_MAX_LENGTH = 5000;

// AGPL source offer: forks must point this at their own repository.
export const SOURCE_REPO_URL = "https://github.com/tschuba/on-duty";
