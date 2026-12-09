import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Per-process key: the HMAC only equalizes lengths for timingSafeEqual, it is not a stored password hash.
const key = randomBytes(32);

// Constant-time string comparison that does not leak the length of the secret.
export function safeEqual(a: string, b: string): boolean {
  const mac = (s: string) => createHmac("sha256", key).update(s).digest();
  return timingSafeEqual(mac(a), mac(b));
}
