import { describe, it, expect, beforeEach } from "vitest";
import {
  checkRateLimit,
  recordFailedAttempt,
  resetRateLimit,
  takeAddressSlot,
} from "../lib/ratelimit.js";

describe("checkRateLimit / recordFailedAttempt", () => {
  beforeEach(() => resetRateLimit("1.2.3.4"));

  it("allows attempts below the lockout threshold", () => {
    for (let i = 0; i < 4; i++) recordFailedAttempt("1.2.3.4");
    expect(checkRateLimit("1.2.3.4").allowed).toBe(true);
  });

  it("locks out after 5 recorded attempts", () => {
    for (let i = 0; i < 5; i++) recordFailedAttempt("1.2.3.4");
    expect(checkRateLimit("1.2.3.4").allowed).toBe(false);
  });

  it("keeps other IPs unaffected", () => {
    for (let i = 0; i < 5; i++) recordFailedAttempt("1.2.3.4");
    expect(checkRateLimit("5.6.7.8").allowed).toBe(true);
  });

  it("resetRateLimit clears the lockout", () => {
    for (let i = 0; i < 5; i++) recordFailedAttempt("1.2.3.4");
    resetRateLimit("1.2.3.4");
    expect(checkRateLimit("1.2.3.4").allowed).toBe(true);
  });
});

describe("bounded store", () => {
  const MIN = 60_000;
  const fill = (n: number, prefix: string, now: number) => {
    for (let i = 0; i < n; i++) recordFailedAttempt(`${prefix}${i}`, now);
  };
  const clear = (n: number, prefix: string) => {
    for (let i = 0; i < n; i++) resetRateLimit(`${prefix}${i}`);
  };

  it("forgets a counter after 15 minutes without a new attempt", () => {
    const t = 1_000_000_000_000;
    for (let i = 0; i < 4; i++) recordFailedAttempt("ttl", t);
    recordFailedAttempt("ttl", t + 16 * MIN); // stale counter starts over: 1, not 5
    expect(checkRateLimit("ttl", t + 16 * MIN).allowed).toBe(true);
    for (let i = 0; i < 3; i++) recordFailedAttempt("ttl", t + 16 * MIN);
    expect(checkRateLimit("ttl", t + 16 * MIN).allowed).toBe(true); // 4 so far
    resetRateLimit("ttl");
  });

  it("lifts a lockout after it expired", () => {
    const t = 2_000_000_000_000;
    for (let i = 0; i < 5; i++) recordFailedAttempt("lock", t);
    expect(checkRateLimit("lock", t + 14 * MIN).allowed).toBe(false);
    expect(checkRateLimit("lock", t + 16 * MIN).allowed).toBe(true);
    recordFailedAttempt("lock", t + 16 * MIN);
    expect(checkRateLimit("lock", t + 16 * MIN).allowed).toBe(true); // counter restarted
    resetRateLimit("lock");
  });

  it("keeps active lockouts when the key cap is reached", () => {
    const t = 3_000_000_000_000;
    for (let i = 0; i < 5; i++) recordFailedAttempt("locked-ip", t);
    fill(10_050, "flood-", t); // beyond the cap of 10 000, all within the TTL
    expect(checkRateLimit("locked-ip", t).allowed).toBe(false);
    clear(10_050, "flood-");
    resetRateLimit("locked-ip");
  });

  it("drops expired entries before live ones", () => {
    const t = 4_000_000_000_000;
    fill(9_999, "old-", t);
    fill(2, "new-", t + 20 * MIN); // sweep removes the old ones
    for (let i = 0; i < 5; i++) recordFailedAttempt("new-lock", t + 20 * MIN);
    expect(checkRateLimit("new-lock", t + 20 * MIN).allowed).toBe(false);
    clear(9_999, "old-");
    clear(2, "new-");
    resetRateLimit("new-lock");
  });
});

describe("takeAddressSlot", () => {
  it("allows one mail per address and window", () => {
    const t = 5_000_000_000_000;
    expect(takeAddressSlot("a@example.org", t)).toBe(true);
    expect(takeAddressSlot("a@example.org", t + 1000)).toBe(false);
    expect(takeAddressSlot("a@example.org", t + 6 * 60_000)).toBe(true);
  });
  it("stays bounded", () => {
    const t = 6_000_000_000_000;
    for (let i = 0; i < 10_100; i++) takeAddressSlot(`m${i}@example.org`, t);
    expect(takeAddressSlot("m10099@example.org", t + 1)).toBe(false); // recent ones stay
    expect(takeAddressSlot("m0@example.org", t + 1)).toBe(true); // oldest was dropped
  });
});
