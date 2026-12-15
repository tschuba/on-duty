import {
  DEFAULT_MAX_KEYS,
  FULL_SWEEP_RETRY_MS,
  countEviction,
  registerSize,
  timedSweep,
} from "./rate-window.js";

type Entry = { count: number; lockedUntil: number; lastAttempt: number };
// Insertion order = order of last attempt (entries are re-inserted on every attempt), so the oldest come first.
const store = new Map<string, Entry>();

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
// Counters without a new attempt for this long are forgotten. Before, they counted forever until a lockout hit.
const COUNTER_TTL_MS = 15 * 60 * 1000;
// shortcut: in-memory per process, counted per instance when running several; upgrade to a shared store then.
registerSize("failed-logins", () => store.size);

const expired = (e: Entry, now: number) =>
  e.lockedUntil > 0 ? e.lockedUntil <= now : e.lastAttempt + COUNTER_TTL_MS <= now;

let lastSweep = 0;
function sweep(now: number): void {
  lastSweep = now;
  timedSweep("failed-logins", () => {
    for (const [k, e] of store) if (expired(e, now)) store.delete(k);
  });
}

/** Makes room for one more key. Drops expired entries, then the oldest counters, active lockouts only as a last resort. */
function makeRoom(now: number): void {
  if (store.size < DEFAULT_MAX_KEYS) return;
  if (now - lastSweep >= FULL_SWEEP_RETRY_MS) sweep(now); // a full store of live keys stays full; do not sweep on every insert
  if (store.size < DEFAULT_MAX_KEYS) return;
  for (const [k, e] of store) {
    if (e.lockedUntil <= now) {
      store.delete(k);
      countEviction("failed-logins");
      return;
    }
  }
  const oldest = store.keys().next().value as string;
  store.delete(oldest);
  countEviction("failed-logins");
}

export function checkRateLimit(ip: string, now = Date.now()): { allowed: boolean } {
  const entry = store.get(ip);
  if (entry && entry.lockedUntil > now) return { allowed: false };
  return { allowed: true };
}

export function recordFailedAttempt(ip: string, now = Date.now()): void {
  if (now - lastSweep >= COUNTER_TTL_MS) sweep(now);
  let entry = store.get(ip);
  if (entry) store.delete(ip);
  else {
    makeRoom(now);
    entry = { count: 0, lockedUntil: 0, lastAttempt: now };
  }
  // Only reset after an actual, previously-set lockout has expired — not for a fresh
  // entry, where lockedUntil defaults to 0 and is always "in the past" relative to
  // now, which used to reset count on every single call and made the lockout
  // (entry.count >= MAX_ATTEMPTS below) unreachable.
  if (entry.lockedUntil > 0 && entry.lockedUntil < now) {
    entry.count = 0;
    entry.lockedUntil = 0;
  }
  // A stale counter (no attempt for COUNTER_TTL_MS) starts over.
  else if (entry.lockedUntil === 0 && entry.lastAttempt + COUNTER_TTL_MS <= now) entry.count = 0;
  entry.count++;
  entry.lastAttempt = now;
  if (entry.count >= MAX_ATTEMPTS) entry.lockedUntil = now + LOCKOUT_MS;
  store.set(ip, entry);
}

// Je Adresse höchstens eine Mail pro Fenster (Backlog 151); true = darf senden und merkt sich den Versand.
const ADDRESS_WINDOW_MS = 5 * 60 * 1000;
const sentTo = new Map<string, number>();
let lastMailSweep = 0;
registerSize("mail-slots", () => sentTo.size);
export function takeAddressSlot(address: string, now = Date.now()): boolean {
  if (sentTo.size >= DEFAULT_MAX_KEYS) {
    if (now - lastMailSweep >= FULL_SWEEP_RETRY_MS) {
      lastMailSweep = now;
      timedSweep("mail-slots", () => {
        for (const [k, at] of sentTo) if (at + ADDRESS_WINDOW_MS < now) sentTo.delete(k);
      });
    }
    if (sentTo.size >= DEFAULT_MAX_KEYS) {
      sentTo.delete(sentTo.keys().next().value as string);
      countEviction("mail-slots");
    }
  }
  const at = sentTo.get(address);
  if (at !== undefined && at + ADDRESS_WINDOW_MS >= now) return false;
  sentTo.delete(address);
  sentTo.set(address, now);
  return true;
}

export function resetRateLimit(ip: string): void {
  store.delete(ip);
}
