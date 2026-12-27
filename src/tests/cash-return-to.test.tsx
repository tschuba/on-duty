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
  for (const k of ["from", "where", "orderBy", "limit", "innerJoin", "leftJoin"])
    c[k] = vi.fn(() => c);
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
    listCashEvents: vi.fn(async () => [
      {
        id: "22222222-2222-4222-8222-222222222222",
        name: "Fest",
        from: "2026-05-01",
        to: null,
        eventId: null,
        entries: 0,
        openCount: 0,
      },
    ]),
    updateCashEvent: vi.fn(async () => undefined),
    createCashEvent: vi.fn(async () => "new"),
    cashEventSummary: vi.fn(async () => ({ any: false })),
    listEntries: vi.fn(async () => ({ rows: [], total: 0 })),
    updateTag: vi.fn(async () => undefined),
    currentYear: vi.fn(async () => ({ id: "y1" })),
    payEntry: vi.fn(async (...a: any[]) => {
      calls.pay.push(a);
    }),
    cancelEntry: vi.fn(async (...a: any[]) => {
      calls.cancel.push(a);
      return { kind: "cancelled" };
    }),
    createEntry: vi.fn(async () => ({ id: "new" })),
    updateOpenEntry: vi.fn(async (...a: any[]) => {
      calls.update.push(a);
    }),
  };
});
vi.mock("../middleware/auth.js", async () => {
  const actual = await vi.importActual<any>("../middleware/auth.js");
  return {
    ...actual,
    requireAuth: () => async (c: any, next: any) => {
      c.set("user", {
        id: "u1",
        name: "T",
        permissions: new Set(["cash:read", "cash:manage", "cash:cancel", "cash:report"]),
        disabled: false,
      });
      await next();
    },
  };
});

const { cashRoutes } = await import("../routes/cash.js");

const RT = "%2Fcash%3Fstatus%3Dopen%26page%3D2";
const form = {
  bookingDate: "2026-03-01",
  description: "x",
  paid: "0",
  amount_0: "10",
  tags_0: "t1",
};

beforeEach(() => {
  calls.pay.length = 0;
  calls.update.length = 0;
  calls.cancel.length = 0;
  entry = {
    id: ID,
    status: "open",
    bookingDate: "2026-03-01",
    description: "Material",
    receiptRef: null,
    paidDate: null,
    originalBookingDate: null,
    donationId: null,
    cashEventId: null,
    reversesEntryId: null,
    createdBy: null,
    cancelledBy: null,
    createdAt: new Date(),
    total: 10,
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
    const html = await (
      await cashRoutes.request(`/${ID}?returnTo=https%3A%2F%2Fevil.example`)
    ).text();
    expect(html).not.toContain("evil.example");
    expect(html).toContain("Zurück zur Liste");
  });
  it("edit form: cancel goes to the caller, form posts with returnTo", async () => {
    const html = await (await cashRoutes.request(`/${ID}/edit?returnTo=${RT}`)).text();
    expect(html).toContain('href="/cash?status=open&amp;page=2"');
    expect(html).toContain(`action="/cash/${ID}/edit?returnTo=${RT}"`);
  });
  it("saving an entry redirects to the caller, else to the list", async () => {
    const withRt = await cashRoutes.request(`/${ID}/edit?returnTo=${RT}`, {
      method: "POST",
      body: formBody(form),
    });
    expect(withRt.status).toBe(302);
    expect(withRt.headers.get("location")).toBe("/cash?status=open&page=2");
    const plain = await cashRoutes.request(`/${ID}/edit`, { method: "POST", body: formBody(form) });
    expect(plain.headers.get("location")).toBe("/cash");
    const bad = await cashRoutes.request(`/${ID}/edit?returnTo=//evil.example`, {
      method: "POST",
      body: formBody(form),
    });
    expect(bad.headers.get("location")).toBe("/cash");
  });
  it("paying and cancelling return to the detail page and keep returnTo", async () => {
    const pay = await cashRoutes.request(`/${ID}/pay?returnTo=${RT}`, {
      method: "POST",
      body: formBody({ paidDate: "2026-03-02" }),
    });
    expect(calls.pay).toHaveLength(1);
    expect(pay.headers.get("location")).toBe(`/cash/${ID}?returnTo=${RT}`);
    const cancel = await cashRoutes.request(`/${ID}/cancel?returnTo=${RT}`, {
      method: "POST",
      body: formBody({}),
    });
    expect(calls.cancel).toHaveLength(1);
    expect(cancel.headers.get("location")).toBe(`/cash/${ID}?returnTo=${RT}`);
    const plain = await cashRoutes.request(`/${ID}/pay`, { method: "POST", body: formBody({}) });
    expect(plain.headers.get("location")).toBe(`/cash/${ID}`);
  });
  it("cash event and tag pages: back to the caller, chain preserved through edit and save", async () => {
    const evId = "22222222-2222-4222-8222-222222222222";
    const tagId = "33333333-3333-4333-8333-333333333333";
    const html = await (await cashRoutes.request(`/events/${evId}?returnTo=${RT}`)).text();
    expect(html).toContain('href="/cash?status=open&amp;page=2"');
    expect(html).toContain("← Zurück<");
    expect(html).toContain(`/cash/events/${evId}/edit?returnTo=${RT}`);
    const edit = await (await cashRoutes.request(`/events/${evId}/edit?returnTo=${RT}`)).text();
    expect(edit).toContain(`href="/cash/events/${evId}?returnTo=${RT}"`);
    expect(edit).toContain(`action="/cash/events/${evId}?returnTo=${RT}"`);
    const save = await cashRoutes.request(`/events/${evId}?returnTo=${RT}`, {
      method: "POST",
      body: formBody({ name: "Fest" }),
    });
    expect(save.headers.get("location")).toBe(`/cash/events/${evId}?returnTo=${RT}`);
    const saveTag = await cashRoutes.request(`/tags/${tagId}?returnTo=${RT}`, {
      method: "POST",
      body: formBody({ name: "X" }),
    });
    expect(saveTag.headers.get("location")).toBe(`/cash/tags/${tagId}?returnTo=${RT}`);
    const plain = await cashRoutes.request(`/tags/${tagId}`, {
      method: "POST",
      body: formBody({ name: "X" }),
    });
    expect(plain.headers.get("location")).toBe(`/cash/tags/${tagId}`);
  });
  it("new entry: form, cancel and save redirect use the caller; save & new keeps returnTo", async () => {
    const html = await (await cashRoutes.request(`/new?returnTo=${RT}`)).text();
    expect(html).toContain('href="/cash?status=open&amp;page=2"');
    expect(html).toContain(`action="/cash/new?returnTo=${RT}"`);
    const saved = await cashRoutes.request(`/new?returnTo=${RT}`, {
      method: "POST",
      body: formBody(form),
    });
    expect(saved.headers.get("location")).toBe("/cash?status=open&page=2");
    const again = await cashRoutes.request(`/new?returnTo=${RT}`, {
      method: "POST",
      body: formBody({ ...form, _action: "save_and_new" }),
    });
    expect(again.headers.get("location")).toBe(`/cash/new?date=2026-03-01&returnTo=${RT}`);
    const plain = await cashRoutes.request("/new", { method: "POST", body: formBody(form) });
    expect(plain.headers.get("location")).toBe("/cash");
  });
});

describe("Kasse: Overlay oder Vollseite (HX-Request)", () => {
  const evId = "22222222-2222-4222-8222-222222222222";
  const tagId = "33333333-3333-4333-8333-333333333333";
  const HX = { "HX-Request": "true" };

  it("Kassenevent neu/bearbeiten: htmx bekommt das Fragment, sonst die Vollseite", async () => {
    for (const path of ["/events/new", `/events/${evId}/edit?returnTo=${RT}`]) {
      const frag = await cashRoutes.request(path, { headers: HX });
      const fragHtml = await frag.text();
      expect(fragHtml).toContain("data-overlay-close");
      expect(fragHtml).not.toContain("<html");
      expect(frag.headers.get("Vary")).toContain("HX-Request");
      const full = await (await cashRoutes.request(path)).text();
      expect(full).toContain("<html");
      expect(full).not.toContain("data-overlay-close");
    }
  });

  it("Kassenevent bearbeiten: Overlay postet mit returnTo, Erfolg liefert HX-Redirect", async () => {
    const frag = await (
      await cashRoutes.request(`/events/${evId}/edit?returnTo=${RT}`, { headers: HX })
    ).text();
    expect(frag).toContain(`hx-post="/cash/events/${evId}?returnTo=${RT}"`);
    const ok = await cashRoutes.request(`/events/${evId}?returnTo=${RT}`, {
      method: "POST",
      headers: HX,
      body: formBody({ name: "Fest" }),
    });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("HX-Redirect")).toBe(`/cash/events/${evId}?returnTo=${RT}`);
  });

  it("Kassenevent: Fehler bleibt als 422 im Formular, Eingaben bleiben erhalten", async () => {
    const cash = await import("../lib/cash.js");
    vi.mocked(cash.updateCashEvent).mockRejectedValueOnce(new cash.CashError("invalidMode"));
    const res = await cashRoutes.request(`/events/${evId}`, {
      method: "POST",
      headers: HX,
      body: formBody({ name: "Neu" }),
    });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain('role="alert"');
    expect(html).toContain('value="Neu"');
    vi.mocked(cash.createCashEvent).mockRejectedValueOnce(new cash.CashError("invalidMode"));
    const full = await cashRoutes.request("/events", {
      method: "POST",
      body: formBody({ name: "Neu" }),
    });
    expect(full.status).toBe(422);
    expect(await full.text()).toContain("<html");
  });

  it("Tag bearbeiten: Fragment per htmx, Vollseite sonst, 422 und HX-Redirect", async () => {
    const cash = await import("../lib/cash.js");
    vi.mocked(cash.listTags).mockResolvedValue([
      { id: tagId, name: "Tag", direction: null, active: true, meaning: null },
    ] as never);
    const frag = await cashRoutes.request(`/tags/${tagId}/edit?returnTo=${RT}`, { headers: HX });
    expect(await frag.text()).toContain("data-overlay-close");
    const full = await (await cashRoutes.request(`/tags/${tagId}/edit`)).text();
    expect(full).toContain("<html");
    expect(full).not.toContain("data-overlay-close");
    const ok = await cashRoutes.request(`/tags/${tagId}?returnTo=${RT}`, {
      method: "POST",
      headers: HX,
      body: formBody({ name: "X" }),
    });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("HX-Redirect")).toBe(`/cash/tags/${tagId}?returnTo=${RT}`);
    vi.mocked(cash.updateTag).mockRejectedValueOnce(new cash.CashError("invalidMode"));
    const bad = await cashRoutes.request(`/tags/${tagId}`, {
      method: "POST",
      headers: HX,
      body: formBody({ name: "X" }),
    });
    expect(bad.status).toBe(422);
    expect(await bad.text()).toContain('role="alert"');
    vi.mocked(cash.listTags).mockResolvedValue([] as never);
  });

  it("system tag edit: htmx gets HX-Redirect to the detail page, plain request a 302", async () => {
    const cash = await import("../lib/cash.js");
    vi.mocked(cash.listTags).mockResolvedValue([
      { id: tagId, name: "Opening balance", direction: null, active: true, meaning: "opening" },
    ] as never);
    const htmx = await cashRoutes.request(`/tags/${tagId}/edit?returnTo=${RT}`, { headers: HX });
    expect(htmx.status).toBe(204);
    expect(htmx.headers.get("HX-Redirect")).toBe(`/cash/tags/${tagId}?returnTo=${RT}`);
    const plain = await cashRoutes.request(`/tags/${tagId}/edit`);
    expect(plain.status).toBe(302);
    expect(plain.headers.get("HX-Redirect")).toBeNull();
    vi.mocked(cash.listTags).mockResolvedValue([] as never);
  });

  it("non-UUID ids on the detail route answer 404 instead of 500 (/tags, /events)", async () => {
    expect((await cashRoutes.request("/tags")).status).toBe(404);
    expect((await cashRoutes.request("/events")).status).toBe(404);
  });
});
