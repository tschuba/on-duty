import { describe, it, expect, vi, beforeEach } from "vitest";
import { formBody } from "./test-utils.js";

// Zurück zum Aufrufer (?returnTo=) in der Kasse: Detail, Bearbeiten, Zahlen/Stornieren.
// lib/cash.js wird teilweise gemockt (keine DB); die Routen-Logik ist echt.
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

const ID = "11111111-1111-4111-8111-111111111111";
let entry: any;
const calls = { pay: [] as any[], update: [] as any[], cancel: [] as any[] };

const chain = (rows: unknown): any => {
  const c: any = Object.assign(Promise.resolve(rows), {});
  for (const k of ["from", "where", "orderBy", "limit", "innerJoin", "leftJoin"]) c[k] = vi.fn(() => c);
  return c;
};
vi.mock("../db/index.js", () => ({
  db: {
    select: vi.fn(() => chain([])),
    transaction: vi.fn(async (cb: any) => cb({ select: vi.fn(() => chain([])) })),
  },
}));
vi.mock("../lib/cash.js", async () => {
  const actual = await vi.importActual<any>("../lib/cash.js");
  return {
    ...actual,
    loadEntry: vi.fn(async () => entry),
    listTags: vi.fn(async () => []),
    tagUsage: vi.fn(async () => new Map()),
    listCashEvents: vi.fn(async () => []),
    currentYear: vi.fn(async () => ({ id: "y1" })),
    payEntry: vi.fn(async (...a: any[]) => { calls.pay.push(a); }),
    cancelEntry: vi.fn(async (...a: any[]) => { calls.cancel.push(a); return { kind: "cancelled" }; }),
    createEntry: vi.fn(async () => ({ id: "new" })),
    updateOpenEntry: vi.fn(async (...a: any[]) => { calls.update.push(a); }),
  };
});
vi.mock("../middleware/auth.js", async () => {
  const actual = await vi.importActual<any>("../middleware/auth.js");
  return {
    ...actual,
    requireAuth: () => async (c: any, next: any) => {
      c.set("user", { id: "u1", name: "T", permissions: new Set(["cash:read", "cash:manage", "cash:cancel", "cash:report"]), disabled: false });
      await next();
    },
  };
});

const { cashRoutes } = await import("../routes/cash.js");

const RT = "%2Fcash%3Fstatus%3Dopen%26page%3D2";
const form = { bookingDate: "2026-03-01", description: "x", paid: "0", amount_0: "10", tags_0: "t1" };

beforeEach(() => {
  calls.pay.length = 0; calls.update.length = 0; calls.cancel.length = 0;
  entry = {
    id: ID, status: "open", bookingDate: "2026-03-01", description: "Material", receiptRef: null, paidDate: null, originalBookingDate: null,
    donationId: null, cashEventId: null, reversesEntryId: null, createdBy: null, cancelledBy: null, createdAt: new Date(), total: 10,
    items: [{ id: "i1", amount: "10", description: null, tagIds: [] }],
  };
});

describe("Kasse: returnTo (Zurück zum Aufrufer)", () => {
  it("detail: neutral back link to the caller; edit, pay and cancel carry returnTo", async () => {
    const html = await (await cashRoutes.request(`/${ID}?returnTo=${RT}`)).text();
    expect(html).toContain('href="/cash?status=open&amp;page=2"');
    expect(html).toContain("← Zurück<");
    expect(html).toContain(`/cash/${ID}/edit?returnTo=${RT}`);
    expect(html).toContain(`action="/cash/${ID}/pay?returnTo=${RT}"`);
    expect(html).toContain(`action="/cash/${ID}/cancel?returnTo=${RT}"`);
  });
  it("detail without returnTo keeps the list link and plain actions", async () => {
    const html = await (await cashRoutes.request(`/${ID}`)).text();
    expect(html).toContain('href="/cash"');
    expect(html).toContain("Zurück zur Liste");
    expect(html).toContain(`action="/cash/${ID}/pay"`);
  });
  it("detail ignores a foreign returnTo", async () => {
    const html = await (await cashRoutes.request(`/${ID}?returnTo=https%3A%2F%2Fevil.example`)).text();
    expect(html).not.toContain("evil.example");
    expect(html).toContain("Zurück zur Liste");
  });
  it("edit form: cancel goes to the caller, form posts with returnTo", async () => {
    const html = await (await cashRoutes.request(`/${ID}/edit?returnTo=${RT}`)).text();
    expect(html).toContain('href="/cash?status=open&amp;page=2"');
    expect(html).toContain(`action="/cash/${ID}/edit?returnTo=${RT}"`);
  });
  it("saving an entry redirects to the caller, else to the list", async () => {
    const withRt = await cashRoutes.request(`/${ID}/edit?returnTo=${RT}`, { method: "POST", body: formBody(form) });
    expect(withRt.status).toBe(302);
    expect(withRt.headers.get("location")).toBe("/cash?status=open&page=2");
    const plain = await cashRoutes.request(`/${ID}/edit`, { method: "POST", body: formBody(form) });
    expect(plain.headers.get("location")).toBe("/cash");
    const bad = await cashRoutes.request(`/${ID}/edit?returnTo=//evil.example`, { method: "POST", body: formBody(form) });
    expect(bad.headers.get("location")).toBe("/cash");
  });
  it("paying and cancelling return to the detail page and keep returnTo", async () => {
    const pay = await cashRoutes.request(`/${ID}/pay?returnTo=${RT}`, { method: "POST", body: formBody({ paidDate: "2026-03-02" }) });
    expect(calls.pay).toHaveLength(1);
    expect(pay.headers.get("location")).toBe(`/cash/${ID}?returnTo=${RT}`);
    const cancel = await cashRoutes.request(`/${ID}/cancel?returnTo=${RT}`, { method: "POST", body: formBody({}) });
    expect(calls.cancel).toHaveLength(1);
    expect(cancel.headers.get("location")).toBe(`/cash/${ID}?returnTo=${RT}`);
    const plain = await cashRoutes.request(`/${ID}/pay`, { method: "POST", body: formBody({}) });
    expect(plain.headers.get("location")).toBe(`/cash/${ID}`);
  });
  it("new entry: form, cancel and save redirect use the caller; save & new keeps returnTo", async () => {
    const html = await (await cashRoutes.request(`/new?returnTo=${RT}`)).text();
    expect(html).toContain('href="/cash?status=open&amp;page=2"');
    expect(html).toContain(`action="/cash/new?returnTo=${RT}"`);
    const saved = await cashRoutes.request(`/new?returnTo=${RT}`, { method: "POST", body: formBody(form) });
    expect(saved.headers.get("location")).toBe("/cash?status=open&page=2");
    const again = await cashRoutes.request(`/new?returnTo=${RT}`, { method: "POST", body: formBody({ ...form, _action: "save_and_new" }) });
    expect(again.headers.get("location")).toBe(`/cash/new?date=2026-03-01&returnTo=${RT}`);
    const plain = await cashRoutes.request("/new", { method: "POST", body: formBody(form) });
    expect(plain.headers.get("location")).toBe("/cash");
  });
});
