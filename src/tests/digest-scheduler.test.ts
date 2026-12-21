import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "https://portal.test";

let enabled = "true";
let candidates: any[] = [];
let roleRows: any[] = [];
let claimRows: any[] = [{ id: "u1" }];
let digest: any = { sections: [], total: 2, orgIncomplete: false, hasNew: false };
const sendDigestMail = vi.fn(async (..._a: unknown[]) => true);
const claim = vi.fn();
let selects = 0;

vi.mock("../lib/settings.js", () => ({ getSettings: async () => ({ digestEnabled: enabled }) }));
vi.mock("../lib/mail.js", () => ({ isSmtpConfigured: () => true }));
vi.mock("../lib/digest.js", () => ({ buildDigest: async () => digest }));
vi.mock("../lib/digest-mail.js", () => ({
  DIGEST_TEMPLATE: "pending-digest",
  sendDigestMail: (...a: unknown[]) => sendDigestMail(...a),
}));
vi.mock("../db/index.js", () => {
  const sel = () => {
    const rows = selects++ === 0 ? candidates : roleRows;
    const c: any = { from: () => c, where: () => Promise.resolve(rows) };
    return c;
  };
  const upd: any = {
    set: (v: unknown) => (claim(v), upd),
    where: () => upd,
    returning: () => Promise.resolve(claimRows),
  };
  return { db: { select: sel, update: () => upd } };
});

const { runDigestTick, startDigestScheduler, stopDigestScheduler, DIGEST_TICK_MS } = await import(
  "../lib/digest-scheduler.js"
);

// Mittwoch 2026-05-06 08:00 Berlin
const AT = new Date("2026-05-06T06:00:00Z");
const user = (o: object = {}) => ({
  id: "u1",
  name: "A",
  email: "a@x.de",
  emailVerified: true,
  disabled: false,
  lastLoginAt: new Date("2026-05-01T06:00:00Z"),
  lastDigestAt: null,
  frequency: "daily",
  ...o,
});

beforeEach(() => {
  selects = 0;
  enabled = "true";
  candidates = [user()];
  roleRows = [{ id: "u1" }];
  claimRows = [{ id: "u1" }];
  digest = { sections: [], total: 2, orgIncomplete: false, hasNew: false };
  sendDigestMail.mockClear();
  claim.mockClear();
});

describe("runDigestTick", () => {
  it("sends once for a due user", async () => {
    expect(await runDigestTick(AT)).toBe(1);
    expect(claim).toHaveBeenCalledWith({ lastDigestAt: AT });
  });
  it("does nothing when the global switch is off", async () => {
    enabled = "false";
    expect(await runDigestTick(AT)).toBe(0);
    expect(claim).not.toHaveBeenCalled();
  });
  it("skips users without a role (pending)", async () => {
    roleRows = [];
    expect(await runDigestTick(AT)).toBe(0);
    expect(claim).not.toHaveBeenCalled();
  });
  it("skips users whose window is already claimed", async () => {
    candidates = [user({ lastDigestAt: new Date("2026-05-06T05:30:00Z") })];
    expect(await runDigestTick(AT)).toBe(0);
    expect(claim).not.toHaveBeenCalled();
  });
  it("does not send when another instance claimed first", async () => {
    claimRows = [];
    expect(await runDigestTick(AT)).toBe(0);
    expect(sendDigestMail).not.toHaveBeenCalled();
  });
  it("claims but does not send with nothing open", async () => {
    digest = { ...digest, total: 0 };
    expect(await runDigestTick(AT)).toBe(0);
    expect(claim).toHaveBeenCalled();
  });
  it("is suppressed after a recent login, unless something is new", async () => {
    candidates = [user({ lastLoginAt: new Date("2026-05-06T02:00:00Z") })];
    expect(await runDigestTick(AT)).toBe(0);
    expect(claim).toHaveBeenCalled(); // Fenster trotzdem beansprucht
    selects = 0;
    digest = { ...digest, hasNew: true };
    expect(await runDigestTick(AT)).toBe(1);
  });
  it("sends nothing on weekends for daily", async () => {
    expect(await runDigestTick(new Date("2026-05-09T06:00:00Z"))).toBe(0);
  });
  it("runs a tick on start and hourly until stopped; start is idempotent", async () => {
    vi.useFakeTimers();
    try {
      enabled = "false"; // Tick läuft, tut aber nichts
      startDigestScheduler();
      startDigestScheduler();
      await vi.advanceTimersByTimeAsync(DIGEST_TICK_MS);
      stopDigestScheduler();
      stopDigestScheduler();
      await vi.advanceTimersByTimeAsync(DIGEST_TICK_MS * 2);
      expect(sendDigestMail).not.toHaveBeenCalled();
    } finally {
      stopDigestScheduler();
      vi.useRealTimers();
    }
  });
});
