import { describe, it, expect, vi, beforeEach } from "vitest";
import { persons, donors, donations } from "../db/schema/index.js";
import { t } from "../i18n/index.js";
import { testDetailPageContract } from "./detail-page-contract.js";
import { formBody } from "./test-utils.js";

function chainOf(rows: unknown) {
  const chain: any = Object.assign(Promise.resolve(rows), {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    limit: vi.fn(() => chain),
  });
  return chain;
}

let donationsFindManyResult: any[] = [];
let donationsFindFirstResult: any = undefined;
let donorsFindManyResult: any[] = [];
let donorLookupResult: any[] = [];
let orgConfigFixture: any[] = [];
let openReceiptsFixture: any[] = [];

const insertCalls: { table: any; values: any }[] = [];
const updateCalls: { table: any; set: any }[] = [];
const deleteCalls: { table: any }[] = [];

const select = vi.fn(() => ({
  from: vi.fn((table: any) => {
    if (table === donors) return chainOf(donorLookupResult);
    if (table === donations) return chainOf(openReceiptsFixture);
    return chainOf([]);
  }),
}));

function makeInsert() {
  return vi.fn((table: any) => ({
    values: vi.fn((vals: any) => {
      insertCalls.push({ table, values: vals });
      const row = { id: "new-id", ...vals };
      return Object.assign(Promise.resolve(undefined), {
        returning: vi.fn(() => Promise.resolve([row])),
      });
    }),
  }));
}

function makeUpdate() {
  return vi.fn((table: any) => ({
    set: vi.fn((vals: any) => {
      updateCalls.push({ table, set: vals });
      return { where: vi.fn(() => Promise.resolve(undefined)) };
    }),
  }));
}

function makeDelete() {
  return vi.fn((table: any) => {
    deleteCalls.push({ table });
    return { where: vi.fn(() => Promise.resolve(undefined)) };
  });
}

const insert = makeInsert();
const update = makeUpdate();
const del = makeDelete();
const transaction = vi.fn(async (cb: any) => cb({ select, insert, update, delete: del }));

vi.mock("../db/index.js", () => ({
  db: {
    query: {
      donors: { findMany: vi.fn(() => Promise.resolve(donorsFindManyResult)) },
      donations: {
        findMany: vi.fn(() => Promise.resolve(donationsFindManyResult)),
        findFirst: vi.fn(() => Promise.resolve(donationsFindFirstResult)),
      },
    },
    select,
    insert,
    update,
    delete: del,
    transaction,
  },
}));

let currentUser = {
  id: "u1",
  permissions: new Set(["donations:record", "donations:delete", "donations:issue-receipts"]),
  disabled: false,
};

vi.mock("../middleware/auth.js", () => ({
  requireAuth: (required?: string | string[]) => async (c: any, next: any) => {
    const need = ([] as string[]).concat(required ?? []);
    if (need.length > 0 && !need.some((p) => currentUser.permissions.has(p)))
      return c.text("forbidden", 403);
    c.set("user", currentUser);
    await next();
  },
}));

vi.mock("../lib/org-config.js", async () => {
  const actual =
    await vi.importActual<typeof import("../lib/org-config.js")>("../lib/org-config.js");
  return {
    ...actual,
    loadOrgConfig: vi.fn(() =>
      Promise.resolve(Object.fromEntries(orgConfigFixture.map((r: any) => [r.key, r.value]))),
    ),
  };
});

let bookedDonationIds: string[] = [];
vi.mock("../lib/cash.js", async () => {
  const actual = await vi.importActual<typeof import("../lib/cash.js")>("../lib/cash.js");
  return {
    ...actual,
    donationEntries: vi.fn(async (ids: string[]) => {
      return new Map(ids.filter((i) => bookedDonationIds.includes(i)).map((i) => [i, `e-${i}`]));
    }),
  };
});

const { donationRoutes } = await import("../routes/donations.js");

beforeEach(() => {
  vi.clearAllMocks();
  insertCalls.length = 0;
  updateCalls.length = 0;
  deleteCalls.length = 0;
  donationsFindManyResult = [];
  donationsFindFirstResult = undefined;
  bookedDonationIds = [];
  donorLookupResult = [];
  orgConfigFixture = [];
  openReceiptsFixture = [];
  currentUser = {
    id: "u1",
    permissions: new Set(["donations:record", "donations:delete", "donations:issue-receipts"]),
    disabled: false,
  };
});

function completeOrgConfig(overrides: Record<string, string> = {}) {
  orgConfigFixture = Object.entries({
    orgName: "Feuerwehr Musterstadt e.V.",
    orgStreet: "Hauptstr.",
    orgHouseNumber: "1",
    orgZip: "12345",
    orgCity: "Musterstadt",
    taxExemptionDate: "2020-01-01",
    taxExemptionNumber: "12/345/6789",
    taxOffice: "Finanzamt Musterstadt",
    taxAssessmentPeriodFrom: "2019",
    taxAssessmentPeriodTo: "2019",
    charitablePurpose: "Förderung des Feuerwehrwesens",
    ...overrides,
  }).map(([key, value]) => ({ key, value }));
}

function makeDonation(overrides: Record<string, unknown> = {}) {
  return {
    id: "don1",
    donorId: "d1",
    amount: "100.00",
    date: "2026-03-01",
    type: "cash",
    purpose: null,
    receiptStatus: "open",
    receiptIssuedAt: null,
    donor: {
      id: "d1",
      personId: "p1",
      person: {
        id: "p1",
        firstName: "Anna",
        lastName: "Bauer",
        street: "Musterweg",
        houseNumber: "5",
        zip: "12345",
        city: "Musterstadt",
      },
    },
    ...overrides,
  };
}

// ── GET / (list) ─────────────────────────────────────────────────────────────

describe("GET /?view=donors", () => {
  it("shows per-donor count/sum/last within the range, incl. donors without donations; no stats/receipt filter", async () => {
    const d = makeDonation({ date: "2026-03-01" });
    donationsFindManyResult = [d, makeDonation({ id: "old", amount: "7.00", date: "2020-01-01" })];
    donorsFindManyResult = [
      d.donor,
      { id: "dx", person: { firstName: "Zed", lastName: "Zorn", companyName: null, member: null } },
    ];
    const html = await (
      await donationRoutes.request("/?view=donors&from=2026-01-01&to=2026-12-31")
    ).text();
    expect(html).toContain("Bauer");
    expect(html).toContain("100,00");
    expect(html).not.toContain("107,00");
    expect(html).toContain("Zorn");
    expect(html).toContain('href="/donors/');
    expect(html).not.toContain('id="donations-stats"');
  });
});

describe("GET / paging", () => {
  it("paginates donations and donors (pageSize 10, page 2)", async () => {
    donationsFindManyResult = Array.from({ length: 12 }, (_, i) =>
      makeDonation({ id: `x${i}`, date: `2026-01-${String(i + 1).padStart(2, "0")}` }),
    );
    donorsFindManyResult = donationsFindManyResult.map((d, i) => ({ ...d.donor, id: `dd${i}` }));
    for (const v of ["", "view=donors&"]) {
      const html = await (await donationRoutes.request(`/?${v}pageSize=10&page=2`)).text();
      expect(html).toContain("12 Spende");
      expect(html.match(/<tr [^>]*class="cursor-pointer hover[ "]/g)).toHaveLength(2);
    }
  });
});

describe("GET /", () => {
  it("lists donations with donor name and formatted amount", async () => {
    donationsFindManyResult = [makeDonation()];
    const res = await donationRoutes.request("/");
    const html = await res.text();
    expect(html).toContain("Bauer");
    expect(html).toContain("100,00");
  });

  it("renders stats over the filtered set, with toggle and open-receipts link", async () => {
    donationsFindManyResult = [
      makeDonation({ date: "2026-03-01" }),
      makeDonation({ id: "don2", amount: "50.50", date: "2025-03-01" }),
    ];
    const html = await (await donationRoutes.request("/?from=2026-01-01&to=2026-12-31")).text();
    expect(html).toContain('id="donations-stats"');
    expect(html).toContain('data-key="donations_statsVisible"');
    expect(html).toContain("receipt=open");
    expect(html).not.toContain("50,50");
  });

  it("stats follow the search and receipt filters", async () => {
    donationsFindManyResult = [
      makeDonation({ amount: "111.00" }),
      makeDonation({
        id: "don2",
        amount: "222.00",
        receiptStatus: "issued",
        donor: { id: "d2", person: { id: "p2", firstName: "Karl", lastName: "Meier" } },
      }),
    ];
    const bySearch = await (await donationRoutes.request("/?search=Meier")).text();
    expect(bySearch).toContain("222,00");
    expect(bySearch).not.toContain("111,00");
    const byReceipt = await (await donationRoutes.request("/?receipt=open")).text();
    expect(byReceipt).toContain("111,00");
    expect(byReceipt).not.toContain("222,00");
  });

  it("filters to donations without a cash booking (booking=none)", async () => {
    donationsFindManyResult = [
      makeDonation({ amount: "111.00" }),
      makeDonation({
        id: "don2",
        amount: "222.00",
        donor: { id: "d2", person: { id: "p2", firstName: "Karl", lastName: "Meier" } },
      }),
    ];
    bookedDonationIds = ["don2"];
    currentUser.permissions.add("cash:read");
    const html = await (await donationRoutes.request("/?booking=none")).text();
    expect(html).toContain("111,00");
    expect(html).not.toContain("222,00");
    expect(html).toContain('type="hidden" name="booking" value="none"');
  });

  it("ignores booking=none without cash read permission", async () => {
    donationsFindManyResult = [makeDonation({ amount: "111.00" })];
    bookedDonationIds = ["don1"];
    const html = await (await donationRoutes.request("/?booking=none")).text();
    expect(html).toContain("111,00");
  });

  it("keeps search, range and receipt state in the hidden page search and the navbar filter dialog", async () => {
    donationsFindManyResult = [makeDonation()];
    const html = await (
      await donationRoutes.request("/?search=Meier&from=2026-02-03&to=2026-05-06&receipt=open")
    ).text();
    expect(html).toContain("data-page-search");
    expect(html).toContain("data-page-filter");
    expect(html).toContain('data-count="2"');
    expect(html).toContain('type="hidden" name="receipt" value="open"');
    expect(html).toContain('type="hidden" name="range" value="custom"');
    expect(html).not.toContain(`class="filter-bar`);
  });

  it("denies the list (and stats) without any donation permission, allows donations:read", async () => {
    donationsFindManyResult = [makeDonation()];
    currentUser = { ...currentUser, permissions: new Set(["members:read"]) };
    expect((await donationRoutes.request("/")).status).toBe(403);
    currentUser = { ...currentUser, permissions: new Set(["donations:read"]) };
    const res = await donationRoutes.request("/");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="donations-stats"');
  });

  it("never shows a receipt link or actions column in the list", async () => {
    completeOrgConfig();
    donationsFindManyResult = [makeDonation()];
    const html = await (await donationRoutes.request("/")).text();
    expect(html).not.toContain("/receipt");
    expect(html).not.toContain("Aktionen");
  });

  it("filters by donor-name search", async () => {
    donationsFindManyResult = [
      makeDonation({ id: "don1" }),
      makeDonation({
        id: "don2",
        donor: {
          id: "d2",
          personId: "p2",
          person: {
            id: "p2",
            firstName: "Ben",
            lastName: "Adler",
            street: null,
            houseNumber: null,
            zip: null,
            city: null,
          },
        },
      }),
    ];
    const res = await donationRoutes.request("/?search=bau");
    const html = await res.text();
    expect(html).toContain("Bauer");
    expect(html).not.toContain("Adler");
  });

  it("filters by date range", async () => {
    donationsFindManyResult = [
      makeDonation({ id: "don1", date: "2026-01-15" }),
      makeDonation({ id: "don2", date: "2026-06-15" }),
    ];
    const res = await donationRoutes.request("/?from=2026-05-01&to=2026-12-31");
    const html = await res.text();
    expect(html).not.toContain("15.01.2026");
    expect(html).toContain("15.06.2026");
  });

  it("resolves range=rel against today and keeps the mode in the search form", async () => {
    const d = (offsetDays: number) => {
      const x = new Date();
      x.setDate(x.getDate() + offsetDays);
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    };
    const ger = (iso: string) => iso.split("-").reverse().join(".");
    donationsFindManyResult = [
      makeDonation({ id: "don1", date: d(-5) }),
      makeDonation({ id: "don2", date: d(-60) }),
    ];
    const html = await (await donationRoutes.request("/?range=rel&rel=P2W&dir=past")).text();
    expect(html).toContain(ger(d(-5)));
    expect(html).not.toContain(ger(d(-60)));
    expect(html).toMatch(/<input type="hidden" name="range" value="rel"(?![^>]*disabled)/);
    expect(html).toMatch(/<input type="hidden" name="rel" value="P2W"(?![^>]*disabled)/);
  });

  it("excludes donations after the 'to' cutoff", async () => {
    donationsFindManyResult = [
      makeDonation({ id: "don1", date: "2026-01-15" }),
      // Weit in der Zukunft: ein Datum nahe "heute" taucht sonst in den Preset-Beschriftungen des Filters auf (z. B. "Letzte 6 Monate").
      makeDonation({ id: "don2", date: "2099-06-15" }),
    ];
    const res = await donationRoutes.request("/?to=2026-03-01");
    const html = await res.text();
    expect(html).toContain("15.01.2026");
    expect(html).not.toContain("15.06.2099");
  });
});

// ── POST / (create) ──────────────────────────────────────────────────────────

describe("POST /", () => {
  it("returns 422 when donor and donation fields are missing", async () => {
    const res = await donationRoutes.request("/", { method: "POST", body: formBody({}) });
    expect(res.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects a zero or non-numeric amount", async () => {
    const res = await donationRoutes.request("/", {
      method: "POST",
      body: formBody({
        firstName: "Anna",
        lastName: "Bauer",
        street: "Musterweg",
        houseNumber: "5",
        zip: "12345",
        city: "Musterstadt",
        amount: "0",
        date: "2026-03-01",
        type: "cash",
      }),
    });
    expect(res.status).toBe(422);
  });

  it("creates a new person, donor and donation together when no personId is given", async () => {
    donorLookupResult = [];
    const res = await donationRoutes.request("/", {
      method: "POST",
      body: formBody({
        firstName: "Anna",
        lastName: "Bauer",
        street: "Musterweg",
        houseNumber: "5",
        zip: "12345",
        city: "Musterstadt",
        amount: "50",
        date: "2026-03-01",
        type: "cash",
      }),
    });
    expect(res.status).toBe(302);
    expect(insertCalls.some((c) => c.table === persons)).toBe(true);
    expect(insertCalls.some((c) => c.table === donors)).toBe(true);
    expect(insertCalls.some((c) => c.table === donations)).toBe(true);
  });

  it("reuses the existing donor (get-or-create) when personId matches one", async () => {
    donorLookupResult = [{ id: "d1", personId: "p1" }];
    const res = await donationRoutes.request("/", {
      method: "POST",
      body: formBody({
        personId: "p1",
        firstName: "Anna",
        lastName: "Bauer",
        street: "Musterweg",
        houseNumber: "5",
        zip: "12345",
        city: "Musterstadt",
        amount: "50",
        date: "2026-03-01",
        type: "transfer",
      }),
    });
    expect(res.status).toBe(302);
    expect(insertCalls.some((c) => c.table === donors)).toBe(false);
    const donationInsert = insertCalls.find((c) => c.table === donations);
    expect(donationInsert?.values.donorId).toBe("d1");
  });
});

// ── Receipt ──────────────────────────────────────────────────────────────────

describe("GET /:id receipt section", () => {
  it("blocks with a link to org-config when org data is incomplete", async () => {
    orgConfigFixture = [];
    donationsFindFirstResult = makeDonation();
    currentUser = {
      ...currentUser,
      permissions: new Set(["donations:issue-receipts", "org:tax-data:read"]),
    };
    const res = await donationRoutes.request("/don1");
    const html = await res.text();
    expect(html).toContain("/organisation#tax-data");
    expect(html).not.toContain("/organisation#master-data");
    expect(html).toContain("disabled");
  });

  it("renders the receipt summary and download link when org data is complete", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation();
    const res = await donationRoutes.request("/don1");
    const html = await res.text();
    expect(html).toContain("Anna Bauer");
    expect(html).toContain(t("donations.receipt.explanation"));
  });

  it("hides the section without donations:issue-receipts or when not required", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation();
    currentUser = { ...currentUser, permissions: new Set(["donations:record"]) };
    expect(await (await donationRoutes.request("/don1")).text()).not.toContain(
      t("donations.receipt.explanation"),
    );
    currentUser = { ...currentUser, permissions: new Set(["donations:issue-receipts"]) };
    donationsFindFirstResult = makeDonation({ receiptStatus: "not_required" });
    expect(await (await donationRoutes.request("/don1")).text()).not.toContain(
      t("donations.receipt.explanation"),
    );
  });

  it("shows who issued the receipt and when, once issued", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation({
      receiptStatus: "issued",
      receiptIssuedAt: new Date("2026-03-05"),
      issuer: { id: "u1", name: "Erika Musterfrau" },
    });
    const res = await donationRoutes.request("/don1");
    const html = await res.text();
    expect(html).toContain("Erika Musterfrau");
    expect(html).toContain("05.03.2026");
  });

  it("falls back to 'unbekannt' when the issuing user is gone", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation({
      receiptStatus: "issued",
      receiptIssuedAt: new Date("2026-03-05"),
      issuer: null,
    });
    const res = await donationRoutes.request("/don1");
    const html = await res.text();
    expect(html).toContain(t("donations.receipt.issuedByUnknown"));
  });
});

describe("GET /:id/receipt.xml", () => {
  it("404s when org data is incomplete", async () => {
    orgConfigFixture = [];
    donationsFindFirstResult = makeDonation();
    const res = await donationRoutes.request("/don1/receipt.xml");
    expect(res.status).toBe(404);
  });

  it("404s when the donation doesn't exist", async () => {
    completeOrgConfig();
    donationsFindFirstResult = undefined;
    const res = await donationRoutes.request("/don1/receipt.xml");
    expect(res.status).toBe(404);
  });

  it("builds the FFW xml-data file with donor, org and amount-in-words", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation({ amount: "100.00", date: "2026-03-01" });
    const res = await donationRoutes.request("/don1/receipt.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/xml");
    expect(res.headers.get("content-disposition")).toContain(
      "Zuwendungsbestaetigung_Bauer_Anna_2026-03-01_don1.xml",
    );
    const xml = await res.text();
    expect(xml).toContain("<form>catalog://Steuerformulare/gemein/034122</form>");
    expect(xml).toContain(
      '<element id="name">Anna Bauer\nMusterweg 5\n12345 Musterstadt</element>',
    );
    expect(xml).toContain('<element id="wert">100,00</element>');
    expect(xml).toContain('<element id="wert2">Einhundert Euro</element>');
    expect(xml).toContain('<element id="datum">01.03.2026 00:00:00</element>');
    expect(xml).toContain('<element id="k1">false</element>');
    expect(xml).toContain('<element id="k2">true</element>');
    expect(xml).toContain('<element id="finamt">Finanzamt Musterstadt</element>');
    expect(xml).toContain('<element id="zeitraum">2019</element>');
  });

  it("transliterates umlauts and strips unsafe characters from the filename", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation({
      donor: {
        id: "d1",
        personId: "p1",
        person: {
          id: "p1",
          firstName: "Jürgen",
          lastName: "Müller-O'Brien",
          street: "Musterweg",
          houseNumber: "5",
          zip: "12345",
          city: "Musterstadt",
        },
      },
    });
    const res = await donationRoutes.request("/don1/receipt.xml");
    expect(res.headers.get("content-disposition")).toContain(
      "Zuwendungsbestaetigung_Mueller-OBrien_Juergen_2026-03-01_don1.xml",
    );
  });
});

describe("POST /:id/mark-issued", () => {
  it("stamps receiptIssuedAt and issuedBy, and redirects to the detail page with download trigger", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation();
    const res = await donationRoutes.request("/don1/mark-issued", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/donations/don1?download=1");
    expect(
      updateCalls.some(
        (c) => c.table === donations && "receiptIssuedAt" in c.set && c.set.issuedBy === "u1",
      ),
    ).toBe(true);
  });
});

describe("POST /:id/delete", () => {
  it("deletes the donation and redirects to the list", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    donationsFindFirstResult = makeDonation({ id });
    const res = await donationRoutes.request(`/${id}/delete`, { method: "POST" });
    expect(res.status).toBe(302);
    expect(deleteCalls.some((c) => c.table === donations)).toBe(true);
  });

  it("refuses once a receipt was issued", async () => {
    donationsFindFirstResult = makeDonation({
      id: "don1",
      receiptStatus: "issued",
      receiptIssuedAt: new Date(),
    });
    const res = await donationRoutes.request("/don1/delete", { method: "POST" });
    expect(res.headers.get("location")).toBe("/donations/don1");
    expect(deleteCalls.some((c) => c.table === donations)).toBe(false);
  });
});

describe("mark-issued with incomplete org data", () => {
  it("does not mark as issued", async () => {
    orgConfigFixture = [];
    donationsFindFirstResult = makeDonation();
    const res = await donationRoutes.request("/don1/mark-issued", { method: "POST" });
    expect(res.headers.get("location")).toBe("/donations/don1");
    expect(updateCalls.length).toBe(0);
  });
});

describe("mark-issued from not_required", () => {
  it("issues the receipt", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation({ receiptStatus: "not_required" });
    await donationRoutes.request("/don1/mark-issued", { method: "POST" });
    expect(updateCalls[0].set.receiptStatus).toBe("issued");
  });
});

describe("GET /:id?download=1", () => {
  it("embeds the xml download only on request", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation({
      receiptStatus: "issued",
      receiptIssuedAt: new Date(),
    });
    expect(await (await donationRoutes.request("/don1?download=1")).text()).toContain(
      '/donations/don1/receipt.xml"',
    );
    expect(await (await donationRoutes.request("/don1")).text()).not.toContain("<iframe");
  });
});

describe("mark-issued from issued / receipt-status", () => {
  it("does not re-stamp an already issued receipt", async () => {
    donationsFindFirstResult = makeDonation({
      receiptStatus: "issued",
      receiptIssuedAt: new Date("2026-03-05"),
    });
    await donationRoutes.request("/don1/mark-issued", { method: "POST" });
    expect(updateCalls.length).toBe(0);
  });

  it("revoke clears issue data and sets open", async () => {
    donationsFindFirstResult = makeDonation({
      receiptStatus: "issued",
      receiptIssuedAt: new Date(),
    });
    const res = await donationRoutes.request("/don1/receipt-status", {
      method: "POST",
      body: formBody({ action: "revoke" }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls[0].set).toEqual({
      receiptStatus: "open",
      receiptIssuedAt: null,
      issuedBy: null,
    });
  });

  it("rejects an invalid transition", async () => {
    donationsFindFirstResult = makeDonation();
    await donationRoutes.request("/don1/receipt-status", {
      method: "POST",
      body: formBody({ action: "revoke" }),
    });
    expect(updateCalls.length).toBe(0);
  });

  it("open -> not_required keeps issue data untouched", async () => {
    donationsFindFirstResult = makeDonation();
    await donationRoutes.request("/don1/receipt-status", {
      method: "POST",
      body: formBody({ action: "markNotRequired" }),
    });
    expect(updateCalls[0].set).toEqual({ receiptStatus: "not_required" });
  });

  it("uses the company name in the receipt filename and XML", async () => {
    completeOrgConfig();
    donationsFindFirstResult = makeDonation({
      donor: {
        person: {
          firstName: "Anna",
          lastName: "Bauer",
          companyName: "Müller GmbH",
          street: "A",
          houseNumber: "1",
          zip: "1",
          city: "X",
          member: null,
        },
      },
    });
    const res = await donationRoutes.request("/don1/receipt.xml");
    expect(res.headers.get("content-disposition")).toContain("Mueller_GmbH");
    expect(await res.text()).toContain("Müller GmbH");
  });
});

testDetailPageContract({
  name: "donations",
  request: (path) => donationRoutes.request(path),
  idPath: "/don1",
  editPath: "/don1/edit",
  editHref: "/donations/don1/edit",
  redirectLocation: "/donations/don1",
  setPermissions: (perms) => {
    currentUser = { ...currentUser, permissions: new Set(perms) };
  },
  readPermissions: ["donations:read"],
  writePermissions: ["donations:read", "donations:record"],
  ensureRecord: () => {
    donationsFindFirstResult = makeDonation({ id: "don1" });
  },
});

describe("returnTo (Zurück zum Aufrufer)", () => {
  const RT = "%2Fdonors%2Fd1";
  beforeEach(() => {
    donationsFindFirstResult = makeDonation({ id: "don1" });
  });
  it("detail: neutral back link, edit link carries returnTo; without it the list link stays", async () => {
    const html = await (await donationRoutes.request(`/don1?returnTo=${RT}`)).text();
    expect(html).toContain('href="/donors/d1"');
    expect(html).toContain("← Zurück<");
    expect(html).toContain(`href="/donations/don1/edit?returnTo=${RT}"`);
    const plain = await (await donationRoutes.request("/don1")).text();
    expect(plain).toContain('href="/donations"');
    expect(plain).toContain("Zurück zur Liste");
  });
  it("edit: cancel and save keep returnTo on the detail page; foreign targets are dropped", async () => {
    const html = await (await donationRoutes.request(`/don1/edit?returnTo=${RT}`)).text();
    expect(html).toContain(`href="/donations/don1?returnTo=${RT}"`);
    const fields = { amount: "10,00", date: "2026-03-01", type: "", purpose: "" };
    const res = await donationRoutes.request(`/don1/edit?returnTo=${RT}`, {
      method: "POST",
      body: formBody(fields),
    });
    expect(res.headers.get("location")).toBe(`/donations/don1?returnTo=${RT}`);
    const bad = await donationRoutes.request("/don1/edit?returnTo=//evil.example", {
      method: "POST",
      body: formBody(fields),
    });
    expect(bad.headers.get("location")).toBe("/donations/don1");
  });
});

describe("GET / all-time preset", () => {
  it("offers 'Gesamter Zeitraum' and marks it as the default", async () => {
    donationsFindManyResult = [makeDonation()];
    const html = await (await donationRoutes.request("/")).text();
    expect(html).toContain('data-qrf-preset="all"');
    expect(html).toContain("Gesamter Zeitraum");
  });
  it("keeps range=all open-ended", async () => {
    donationsFindManyResult = [makeDonation({ date: "2001-01-01" })];
    expect(await (await donationRoutes.request("/?range=all")).text()).toContain("Bauer");
  });
});
