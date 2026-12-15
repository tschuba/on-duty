import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  inventoryItems,
  inventoryItemTags,
  inventoryItemNumbers,
  inventoryItemSerials,
  inventoryItemAssignments,
  inventoryFieldValues,
  inventoryInspections,
  inventoryInspectionRecords,
  lendingItems,
} from "../db/schema/index.js";
import { formBody } from "./test-utils.js";
import { testDetailPageContract } from "./detail-page-contract.js";
import { t } from "../i18n/index.js";

process.env.CHILDREN_AGE_LIMIT = "12";
process.env.YOUTH_AGE_LIMIT = "18";
process.env.OIDC_APP_URL = "http://localhost:3000";

let itemsFindManyResult: any[] = [];
let itemsFindFirstResult: any = undefined;
let membersFindManyResult: any[] = [];
let numbersFindManyResult: any[] = [];
let fieldDefsFindManyResult: any[] = [];
let fieldValuesFindManyResult: any[] = [];
let inspectionsFindManyResult: any[] = [];
let inspectionFindFirstResult: any = undefined;
let inspectionRecordsFindManyResult: any[] = [];
let recordFindFirstResult: any = undefined;
let txLatestResult: any[] = [];
let selectWhereResult: any[] = [];
let selectDistinctWhereResult: any[] = [];
let personFindFirstResult: any = { id: "person1" };
let templatesFindManyResult: any[] = [];
let itemTemplatesFindManyResult: any[] = [];
let itemTemplateFindFirstResult: any = undefined;
let lendingItemFindFirstResult: any = undefined;
let lendingItemsFindManyResult: any[] = [];
let lendingLoanFindFirstResult: any = undefined;

const insertCalls: { table: any; values: any }[] = [];
const updateCalls: { table: any; set: any }[] = [];
const deleteCalls: { table: any }[] = [];

function makeInsert() {
  return vi.fn((table: any) => ({
    values: vi.fn((vals: any) => {
      insertCalls.push({ table, values: vals });
      const row = { id: "new-id", ...(Array.isArray(vals) ? vals[0] : vals) };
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
const transaction = vi.fn(async (cb: any) =>
  cb({
    insert,
    update,
    delete: del,
    select: vi.fn(() => ({
      from: vi.fn(() => ({ where: vi.fn(() => Promise.resolve(txLatestResult)) })),
    })),
  }),
);

vi.mock("../db/index.js", () => ({
  db: {
    query: {
      inventoryItems: {
        findMany: vi.fn(() => Promise.resolve(itemsFindManyResult)),
        findFirst: vi.fn(() => Promise.resolve(itemsFindFirstResult)),
      },
      inventoryItemNumbers: {
        findMany: vi.fn(() => Promise.resolve(numbersFindManyResult)),
      },
      inventoryFieldDefs: { findMany: vi.fn(() => Promise.resolve(fieldDefsFindManyResult)) },
      inventoryInspections: {
        findMany: vi.fn(() => Promise.resolve(inspectionsFindManyResult)),
        findFirst: vi.fn(() => Promise.resolve(inspectionFindFirstResult)),
      },
      inventoryInspectionRecords: {
        findMany: vi.fn(() => Promise.resolve(inspectionRecordsFindManyResult)),
        findFirst: vi.fn(() => Promise.resolve(recordFindFirstResult)),
      },
      inventoryTemplates: {
        findMany: vi.fn(() => Promise.resolve(itemTemplatesFindManyResult)),
        findFirst: vi.fn(() => Promise.resolve(itemTemplateFindFirstResult)),
      },
      inventoryInspectionTemplates: {
        findMany: vi.fn(() => Promise.resolve(templatesFindManyResult)),
      },
      inventoryFieldValues: { findMany: vi.fn(() => Promise.resolve(fieldValuesFindManyResult)) },
      members: {
        findMany: vi.fn(() => Promise.resolve(membersFindManyResult)),
      },
      persons: {
        findFirst: vi.fn(() => Promise.resolve(personFindFirstResult)),
      },
      lendingItems: {
        findFirst: vi.fn(() => Promise.resolve(lendingItemFindFirstResult)),
        findMany: vi.fn(() => Promise.resolve(lendingItemsFindManyResult)),
      },
      lendingLoans: {
        findFirst: vi.fn(() => Promise.resolve(lendingLoanFindFirstResult)),
        findMany: vi.fn(() => Promise.resolve([])),
      },
    },
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        innerJoin: vi.fn(() => ({ where: vi.fn(() => Promise.resolve([{ n: 0 }])) })),
        where: vi.fn(() => Promise.resolve(selectWhereResult)),
        groupBy: vi.fn(() => Promise.resolve([])),
      })),
    })),
    selectDistinct: vi.fn(() => ({
      from: vi.fn(() => ({ where: vi.fn(() => Promise.resolve(selectDistinctWhereResult)) })),
    })),
    insert,
    update,
    delete: del,
    transaction,
  },
}));

let currentUser = {
  id: "u1",
  permissions: new Set(["inventory:read", "inventory:manage", "inventory:inspect"]),
  disabled: false,
};

// Spy, damit Routen-Tests prüfen können, welche Argumente die Route an den Store übergibt (die DB-Mocks ignorieren where-Klauseln).
vi.mock("../lib/inventory-store.js", async (importOriginal) => {
  const m = await importOriginal<typeof import("../lib/inventory-store.js")>();
  return {
    ...m,
    deleteInspectionRecord: vi.fn(m.deleteInspectionRecord),
    updateItem: vi.fn(m.updateItem),
  };
});
vi.mock("../lib/org-config.js", async () => ({
  ...(await vi.importActual<typeof import("../lib/org-config.js")>("../lib/org-config.js")),
  loadOrgConfig: vi.fn(() => Promise.resolve({})),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: () => async (c: any, next: any) => {
    c.set("user", currentUser);
    await next();
  },
}));

const { inventoryRoutes } = await import("../routes/inventory.js");

beforeEach(() => {
  vi.clearAllMocks();
  insertCalls.length = 0;
  updateCalls.length = 0;
  deleteCalls.length = 0;
  itemsFindManyResult = [];
  itemsFindFirstResult = undefined;
  membersFindManyResult = [];
  numbersFindManyResult = [];
  fieldDefsFindManyResult = [];
  fieldValuesFindManyResult = [];
  inspectionsFindManyResult = [];
  inspectionFindFirstResult = undefined;
  recordFindFirstResult = undefined;
  txLatestResult = [];
  templatesFindManyResult = [];
  itemTemplatesFindManyResult = [];
  itemTemplateFindFirstResult = undefined;
  lendingItemFindFirstResult = undefined;
  lendingItemsFindManyResult = [];
  lendingLoanFindFirstResult = undefined;
  inspectionRecordsFindManyResult = [];
  selectWhereResult = [];
  selectDistinctWhereResult = [];
  personFindFirstResult = { id: "person1" };
  currentUser = {
    id: "u1",
    permissions: new Set(["inventory:read", "inventory:manage", "inventory:inspect"]),
    disabled: false,
  };
});

function makeItem(overrides: Record<string, unknown> = {}) {
  return {
    id: "item1",
    name: "TSF-W",
    commissionedAt: null,
    numbers: [],
    purchasePrice: null,
    notes: null,
    retiredAt: null,
    retiredReason: null,
    quantity: 1,
    retiredQuantity: 0,
    serials: [],
    inspections: [],
    tags: [],
    assignments: [],
    ...overrides,
  };
}

// ── GET / (list) ─────────────────────────────────────────────────────────────

describe("GET / help link", () => {
  it("links to the inventory help from the title", async () => {
    expect(await (await inventoryRoutes.request("/")).text()).toContain(
      'href="/help/inventory?from=/inventory#flow"',
    );
  });
});

describe("GET / import button", () => {
  it("is shown only with import:run", async () => {
    expect(await (await inventoryRoutes.request("/")).text()).not.toContain(
      "/import?kind=inventory",
    );
    currentUser = { ...currentUser, permissions: new Set(["inventory:read", "import:run"]) };
    expect(await (await inventoryRoutes.request("/")).text()).toContain("/import?kind=inventory");
    currentUser = { ...currentUser, permissions: new Set(["inventory:read", "inventory:manage"]) };
  });
});

describe("GET / pagination", () => {
  const many = () =>
    Array.from({ length: 30 }, (_, i) =>
      makeItem({ id: `i${i}`, name: `Item${String(i).padStart(2, "0")}X` }),
    );
  const count = (html: string) => (html.match(/Item\d\dX/g) ?? []).length;

  it("page 1 shows 25, page 2 shows 5", async () => {
    itemsFindManyResult = many();
    expect(count(await (await inventoryRoutes.request("/")).text())).toBe(25);
    expect(count(await (await inventoryRoutes.request("/?page=2")).text())).toBe(5);
  });

  it("respects pageSize", async () => {
    itemsFindManyResult = many();
    expect(count(await (await inventoryRoutes.request("/?pageSize=10")).text())).toBe(10);
  });

  it("clamps page to last page", async () => {
    itemsFindManyResult = many();
    expect(count(await (await inventoryRoutes.request("/?page=99")).text())).toBe(5);
  });
});

describe("GET /", () => {
  it("lists items with styled tag badges (icon on the first styled tag, other tags neutral)", async () => {
    itemsFindManyResult = [makeItem({ tags: [{ tag: "Fahrzeug" }, { tag: "Halle 2" }] })];
    const res = await inventoryRoutes.request("/");
    const html = await res.text();
    expect(html).toContain("TSF-W");
    expect(html).toMatch(
      /<span class="badge badge-sm badge-primary gap-1"><span class="icon-\[tabler--[a-z-]+\] [^"]*" aria-hidden="true"><\/span>Fahrzeug<\/span>/,
    );
    expect(html).toContain(
      'class="badge badge-sm badge-ghost hidden lg:inline-flex">Halle 2</span>',
    );
    expect(html).toContain("lg:hidden");
    expect(html).not.toContain("inventory-category-select");
    expect(html).not.toContain('name="category"');
  });

  it("hides retired items by default", async () => {
    itemsFindManyResult = [
      makeItem({ id: "a", name: "Aktiv" }),
      makeItem({ id: "b", name: "Alt", retiredAt: "2026-01-01" }),
    ];
    const res = await inventoryRoutes.request("/");
    const html = await res.text();
    expect(html).toContain("Aktiv");
    expect(html).not.toContain("Alt");
  });

  it("shows retired items with ?status=retired", async () => {
    itemsFindManyResult = [makeItem({ id: "b", name: "Alt", retiredAt: "2026-01-01" })];
    const res = await inventoryRoutes.request("/?status=retired");
    const html = await res.text();
    expect(html).toContain("Alt");
  });

  it("ignores the removed category filter", async () => {
    itemsFindManyResult = [
      makeItem({ id: "a", name: "Fahrzeugname" }),
      makeItem({ id: "b", name: "Jacke" }),
    ];
    const html = await (await inventoryRoutes.request("/?category=ppe")).text();
    expect(html).toContain("Fahrzeugname");
    expect(html).toContain("Jacke");
  });

  it("filters by tag (item must carry any selected tag)", async () => {
    itemsFindManyResult = [
      makeItem({ id: "a", name: "Mit Tag", tags: [{ tag: "gross" }] }),
      makeItem({ id: "b", name: "Anderer Tag", tags: [{ tag: "klein" }] }),
      makeItem({ id: "c", name: "Ohne Tag", tags: [] }),
    ];
    const one = await (await inventoryRoutes.request("/?tag=gross")).text();
    expect(one).toContain("Mit Tag");
    expect(one).not.toContain("Anderer Tag");
    expect(one).not.toContain("Ohne Tag");
    const both = await (await inventoryRoutes.request("/?tag=gross&tag=klein")).text();
    expect(both).toContain("Mit Tag");
    expect(both).toContain("Anderer Tag");
    expect(both).not.toContain("Ohne Tag");
  });
});

describe("GET / filter dialog", () => {
  it("renders one dialog with due, tag, inspection and archived sections; no lendable without lending:read", async () => {
    itemsFindManyResult = [makeItem({ tags: [{ tag: "gross" }] })];
    const html = await (await inventoryRoutes.request("/")).text();
    expect(html).toContain('id="inventory-filter-dialog"');
    expect(html).not.toContain("data-msf-param");
    for (const v of ["overdue", "soon"]) expect(html).toContain(`name="due" value="${v}"`);
    expect(html).toContain('name="tag" value="gross"');
    expect(html).toContain('name="status" value="retired"');
    expect(html).not.toContain('name="status" value="lendable"');
    expect(html).not.toContain('<span class="badge badge-sm">');
  });

  it("counts sections that deviate from the default (toggle = one group) in the badge", async () => {
    currentUser = lendingManager();
    itemsFindManyResult = [makeItem()];
    const html = await (
      await inventoryRoutes.request("/?due=overdue&due=soon&status=retired&status=lendable")
    ).text();
    expect(html).toMatch(/name="status" value="lendable"[^>]*checked/);
    expect(html).toContain('data-count="2"');
  });

  it("keeps q and nocoords as hidden dialog fields", async () => {
    itemsFindManyResult = [makeItem()];
    const html = await (await inventoryRoutes.request("/?q=a&nocoords=1")).text();
    expect(html).toContain('type="hidden" name="q" value="a"');
    expect(html).toContain('type="hidden" name="nocoords" value="1"');
  });
});

// ── POST / (create) ──────────────────────────────────────────────────────────

describe("POST /", () => {
  it("rejects a missing name", async () => {
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "" }),
    });
    expect(res.status).toBe(422);
    expect(insertCalls.length).toBe(0);
  });

  it("creates an item with tags", async () => {
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "Helm", tags: "schnell,gross" }),
    });
    expect(res.status).toBe(302);
    expect(insertCalls[0].table).toBe(inventoryItems);
    expect(insertCalls[0].values).toMatchObject({ name: "Helm" });
    expect(insertCalls[1].table).toBe(inventoryItemTags);
    expect(insertCalls[1].values).toEqual([
      { inventoryItemId: "new-id", tag: "schnell" },
      { inventoryItemId: "new-id", tag: "gross" },
    ]);
  });

  it("drops assignedMemberId without the assignments field (no assignment row is inserted)", async () => {
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "Helm", assignedMemberId: "m1" }),
    });
    expect(res.status).toBe(302);
    expect(insertCalls.some((c) => c.table === inventoryItemAssignments)).toBe(false);
  });

  it("assigns a single ppe item to a member", async () => {
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        name: "Jacke",
        quantity: "1",
        assignedMemberId: "m1",
        enabledFields: "assignments",
      }),
    });
    expect(res.status).toBe(302);
    expect(insertCalls.find((c) => c.table === inventoryItemAssignments)?.values).toEqual([
      { inventoryItemId: "new-id", memberId: "m1", quantity: 1 },
    ]);
  });

  it("rejects a batch assignment total exceeding quantity", async () => {
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({
        name: "Helme",
        quantity: "3",
        enabledFields: ["quantity", "assignments"],
        assignments: JSON.stringify([
          { memberId: "m1", quantity: 2 },
          { memberId: "m2", quantity: 2 },
        ]),
      }),
    });
    expect(res.status).toBe(422);
    expect(insertCalls.length).toBe(0);
  });
});

// ── Retire / reactivate ──────────────────────────────────────────────────────

describe("POST /:id/retire and /:id/reactivate", () => {
  it("sets retiredAt (and an optional reason) on retire", async () => {
    itemsFindFirstResult = makeItem();
    const res = await inventoryRoutes.request("/item1/retire", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ retiredReason: "kaputt" }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls[0].set.retiredReason).toBe("kaputt");
    expect(updateCalls[0].set.retiredQuantity).toBe(1);
    expect(typeof updateCalls[0].set.retiredAt).toBe("string");
  });

  it("clears retiredAt/retiredReason/retiredQuantity on reactivate", async () => {
    const res = await inventoryRoutes.request("/item1/reactivate", { method: "POST" });
    expect(res.status).toBe(302);
    expect(updateCalls[0].set).toEqual({
      retiredAt: null,
      retiredReason: null,
      retiredQuantity: 0,
    });
  });
});

// ── Verleih-Flag im Formular ────────────────────────────────────────────────

const lendingManager = () => ({
  id: "u1",
  permissions: new Set(["inventory:read", "inventory:manage", "lending:read", "lending:manage"]),
  disabled: false,
});
const post = (path: string, fields: Record<string, string | string[]>) =>
  inventoryRoutes.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formBody(fields),
  });

describe("lendable flag on POST /", () => {
  it("creates a lending_items row in the same transaction, individualTracking from quantity", async () => {
    currentUser = lendingManager();
    const res = await post("/", { name: "Helm", lendable: "1" });
    expect(res.status).toBe(302);
    expect(insertCalls.find((c) => c.table === lendingItems)?.values).toEqual({
      inventoryItemId: "new-id",
      individualTracking: true,
      publicRequestable: false,
      publicDescription: null,
      maxRequestQuantity: 0,
      timesRequired: false,
    });
  });

  it("stores lending config given at creation", async () => {
    currentUser = lendingManager();
    await post("/", {
      name: "Helm",
      lendable: "1",
      quantity: "5",
      enabledFields: "quantity",
      publicRequestable: "1",
      maxRequestLimited: "1",
      maxRequestQuantity: "3",
      timesRequired: "1",
    });
    expect(insertCalls.find((c) => c.table === lendingItems)?.values).toEqual({
      inventoryItemId: "new-id",
      individualTracking: false,
      publicRequestable: true,
      publicDescription: null,
      maxRequestQuantity: 3,
      timesRequired: true,
    });
  });

  it("uses batch tracking for quantity > 1", async () => {
    currentUser = lendingManager();
    await post("/", { name: "Helm", lendable: "1", quantity: "5", enabledFields: "quantity" });
    expect(insertCalls.find((c) => c.table === lendingItems)?.values.individualTracking).toBe(
      false,
    );
  });

  it("ignores the flag without lending:manage (server-side)", async () => {
    await post("/", { name: "Helm", lendable: "1" });
    expect(insertCalls.find((c) => c.table === lendingItems)).toBeUndefined();
  });
});

describe("returnTo on POST /", () => {
  it("redirects back with the new lending item id filled in", async () => {
    currentUser = lendingManager();
    const res = await post("/", {
      name: "Helm",
      lendable: "1",
      lendableForced: "1",
      returnTo: "/inventory/lending/loans/new?a=1&item={id}",
    });
    expect(res.headers.get("location")).toBe("/inventory/lending/loans/new?a=1&item=new-id");
  });

  it("ignores foreign returnTo targets", async () => {
    currentUser = lendingManager();
    const res = await post("/", { name: "Helm", returnTo: "//evil.com" });
    expect(res.headers.get("location")).toBe("/inventory/new-id");
  });

  it("GET /new passes returnTo and forced lendable to the template links", async () => {
    currentUser = lendingManager();
    const res = await inventoryRoutes.request(
      "/new?lendable=1&returnTo=%2Finventory%2Flending%2Floans%2Fnew",
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(
      "/inventory/new?template=none&returnTo=%2Finventory%2Flending%2Floans%2Fnew&lendable=1",
    );
  });
});

describe("returnTo (Zurück zum Aufrufer) auf Detail und Bearbeiten", () => {
  const RT = "%2Finventory%2Flending%3Fstatus%3Dopen";
  it("detail: neutral back link, edit link carries returnTo", async () => {
    itemsFindFirstResult = makeItem();
    currentUser = lendingManager();
    const html = await (await inventoryRoutes.request(`/item1?returnTo=${RT}`)).text();
    expect(html).toContain('href="/inventory/lending?status=open"');
    expect(html).toContain("← Zurück<");
    expect(html).toContain(`/inventory/item1/edit?returnTo=${RT}`);
  });
  it("detail without returnTo keeps the list link", async () => {
    itemsFindFirstResult = makeItem();
    currentUser = lendingManager();
    const html = await (await inventoryRoutes.request("/item1")).text();
    expect(html).toContain("Zurück zur Liste");
    expect(html).toContain('href="/inventory/item1/edit"');
  });
  it("edit form carries returnTo through cancel and hidden field; saving redirects to the detail page with it", async () => {
    itemsFindFirstResult = makeItem();
    currentUser = lendingManager();
    const html = await (await inventoryRoutes.request(`/item1/edit?returnTo=${RT}`)).text();
    expect(html).toContain(`href="/inventory/item1?returnTo=${RT}"`);
    expect(html).toContain('name="returnTo" value="/inventory/lending?status=open"');
    const res = await post(`/item1?returnTo=${RT}`, { name: "TSF-W", enabledFields: "quantity" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/inventory/item1?returnTo=${RT}`);
  });
  it("hidden form field wins and foreign targets are dropped", async () => {
    itemsFindFirstResult = makeItem();
    currentUser = lendingManager();
    const viaField = await post("/item1", {
      name: "TSF-W",
      enabledFields: "quantity",
      returnTo: "/members",
    });
    expect(viaField.headers.get("location")).toBe("/inventory/item1?returnTo=%2Fmembers");
    const bad = await post("/item1", {
      name: "TSF-W",
      enabledFields: "quantity",
      returnTo: "//evil.com",
    });
    expect(bad.headers.get("location")).toBe("/inventory/item1");
  });
  it("retire and reactivate keep returnTo", async () => {
    itemsFindFirstResult = makeItem();
    expect((await post(`/item1/retire?returnTo=${RT}`, {})).headers.get("location")).toBe(
      `/inventory/item1?returnTo=${RT}`,
    );
    expect((await post(`/item1/reactivate?returnTo=${RT}`, {})).headers.get("location")).toBe(
      `/inventory/item1?returnTo=${RT}`,
    );
  });
});

describe("POST /:id passes all child data to the store", () => {
  it("hands tags, numbers, serials, free fields and assignments to updateItem unchanged", async () => {
    fieldDefsFindManyResult = [
      { id: "d1", name: "Nennweite", type: "text", options: null, archived: false },
    ];
    itemsFindFirstResult = makeItem({
      quantity: 3,
      enabledFields: ["quantity", "numbers", "serials", "assignments"],
    });
    const res = await post("/item1", {
      name: "Helme",
      quantity: "3",
      enabledFields: ["quantity", "numbers", "serials", "assignments"],
      numbers: ["N-1", "N-2"],
      serials: ["S-1"],
      freeFields: "d1",
      ff_d1: "DN 80",
      assignments: JSON.stringify([{ memberId: "m1", quantity: 2 }]),
    });
    expect(res.status).toBe(302);
    const { updateItem } = await import("../lib/inventory-store.js");
    const arg = vi.mocked(updateItem).mock.calls[0][0];
    expect(arg).toMatchObject({
      id: "item1",
      numbers: ["N-1", "N-2"],
      serials: ["S-1"],
      free: [{ fieldDefId: "d1", value: "DN 80" }],
      assignments: [{ memberId: "m1", quantity: 2 }],
    });
    expect(arg.values).toMatchObject({ name: "Helme", quantity: 3 });
  });
});

describe("lendable flag on POST /:id", () => {
  const base = { name: "TSF-W", enabledFields: "quantity" };

  it("marks an existing item lendable", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem();
    const res = await post("/item1", { ...base, lendable: "1" });
    expect(res.status).toBe(302);
    expect(insertCalls.find((c) => c.table === lendingItems)?.values).toEqual({
      inventoryItemId: "item1",
      individualTracking: true,
      publicRequestable: false,
      publicDescription: null,
      maxRequestQuantity: 0,
      timesRequired: false,
    });
  });

  it("refuses to make a retired item lendable", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ retiredAt: "2026-01-01" });
    const res = await post("/item1", { ...base, lendable: "1" });
    expect(res.status).toBe(422);
    expect(insertCalls.find((c) => c.table === lendingItems)).toBeUndefined();
  });

  it("removes the flag when no loans exist", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem();
    lendingItemFindFirstResult = { id: "li1" };
    const res = await post("/item1", base);
    expect(res.status).toBe(302);
    expect(deleteCalls.some((c) => c.table === lendingItems)).toBe(true);
  });

  it("refuses to remove the flag while loans exist", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem();
    lendingItemFindFirstResult = { id: "li1" };
    lendingLoanFindFirstResult = { id: "loan1" };
    const res = await post("/item1", base);
    expect(res.status).toBe(422);
    expect(deleteCalls.some((c) => c.table === lendingItems)).toBe(false);
  });

  it("leaves lending untouched without lending:manage", async () => {
    itemsFindFirstResult = makeItem();
    lendingItemFindFirstResult = { id: "li1" };
    const res = await post("/item1", base);
    expect(res.status).toBe(302);
    expect(deleteCalls.some((c) => c.table === lendingItems)).toBe(false);
    expect(insertCalls.find((c) => c.table === lendingItems)).toBeUndefined();
  });

  it("passes no lending data to the store without lending:manage, even when the form sends it", async () => {
    itemsFindFirstResult = makeItem();
    lendingItemFindFirstResult = { id: "li1" };
    await post("/item1", {
      ...base,
      lendable: "1",
      publicRequestable: "1",
      publicDescription: "<p>x</p>",
    });
    const { updateItem } = await import("../lib/inventory-store.js");
    expect(updateItem).toHaveBeenCalledTimes(1);
    expect(vi.mocked(updateItem).mock.calls[0][0].lending).toBeUndefined();
  });

  it("passes the current lending item id and change to the store with lending:manage", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem();
    lendingItemFindFirstResult = { id: "li1" };
    await post("/item1", { ...base, lendable: "1", publicRequestable: "1" });
    const { updateItem } = await import("../lib/inventory-store.js");
    expect(vi.mocked(updateItem).mock.calls[0][0].lending).toMatchObject({
      existingId: "li1",
      change: null,
      publicRequestable: true,
    });
  });

  it("saves publicRequestable/maxRequestQuantity/timesRequired for an already-lendable item", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 5 });
    lendingItemFindFirstResult = { id: "li1", individualTracking: false };
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      publicRequestable: "1",
      maxRequestLimited: "1",
      maxRequestQuantity: "3",
      timesRequired: "1",
    });
    expect(res.status).toBe(302);
    expect(updateCalls.find((c) => c.table === lendingItems)?.set).toEqual({
      publicRequestable: true,
      publicDescription: null,
      maxRequestQuantity: 3,
      timesRequired: true,
    });
  });

  it("sanitizes publicDescription on save", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 5 });
    lendingItemFindFirstResult = { id: "li1", individualTracking: false };
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      publicDescription: "<p>12 €</p><script>x()</script><img src=x onerror=y()>",
    });
    expect(res.status).toBe(302);
    expect((updateCalls.find((c) => c.table === lendingItems)?.set as any).publicDescription).toBe(
      "<p>12 €</p>",
    );
  });

  it("rejects an overlong publicDescription", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 5 });
    lendingItemFindFirstResult = { id: "li1", individualTracking: false };
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      publicDescription: `<p>${"a".repeat(5001)}</p>`,
    });
    expect(res.status).toBe(422);
    expect(updateCalls.find((c) => c.table === lendingItems)).toBeUndefined();
  });

  it("rejects an invalid maxRequestQuantity", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 5 });
    lendingItemFindFirstResult = { id: "li1", individualTracking: false };
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      maxRequestLimited: "1",
      maxRequestQuantity: "0",
    });
    expect(res.status).toBe(422);
    expect(updateCalls.find((c) => c.table === lendingItems)).toBeUndefined();
    const html = await res.text();
    expect(html).toMatch(/name="maxRequestLimited"[^>]*checked/);
    expect(html).not.toMatch(/id="max-request-quantity"[^>]*hidden/);
    expect(html).toContain(t("lending.loans.error.invalidQuantity"));
  });

  it("round-trips an unchanged maxRequestQuantity through edit GET -> POST", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 5 });
    lendingItemFindFirstResult = {
      id: "li1",
      individualTracking: false,
      publicRequestable: true,
      publicDescription: null,
      maxRequestQuantity: 3,
      timesRequired: true,
    };
    const editHtml = await (await inventoryRoutes.request("/item1/edit")).text();
    expect(editHtml).toMatch(/name="maxRequestQuantity"[^>]*value="3"/);
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      publicRequestable: "1",
      maxRequestLimited: "1",
      maxRequestQuantity: "3",
      timesRequired: "1",
    });
    expect(res.status).toBe(302);
    expect(updateCalls.find((c) => c.table === lendingItems)?.set).toEqual({
      publicRequestable: true,
      publicDescription: null,
      maxRequestQuantity: 3,
      timesRequired: true,
    });
  });

  it("switches to batch tracking and enforces maxRequestQuantity when quantity grows past 1 after lending was enabled at quantity 1", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 1 });
    lendingItemFindFirstResult = { id: "li1", individualTracking: true };
    lendingLoanFindFirstResult = undefined; // no loans yet — mode may still follow quantity
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      maxRequestLimited: "1",
      maxRequestQuantity: "3",
    });
    expect(res.status).toBe(302);
    expect(updateCalls.find((c) => c.table === lendingItems)?.set).toEqual({
      publicRequestable: false,
      publicDescription: null,
      maxRequestQuantity: 3,
      timesRequired: false,
    });
  });

  it("keeps individualTracking fixed once a loan exists, even if quantity grows", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 1 });
    lendingItemFindFirstResult = { id: "li1", individualTracking: true };
    lendingLoanFindFirstResult = { id: "loan1" };
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      maxRequestLimited: "1",
      maxRequestQuantity: "3",
    });
    expect(res.status).toBe(302);
    // individualTracking still true (fixed by existing loan) — maxRequestQuantity is ignored, not saved
    expect(updateCalls.find((c) => c.table === lendingItems)?.set).toEqual({
      publicRequestable: false,
      publicDescription: null,
      maxRequestQuantity: 0,
      timesRequired: false,
    });
  });

  it("rejects a maxRequestQuantity above the batch quantity", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 5 });
    lendingItemFindFirstResult = { id: "li1", individualTracking: false };
    const res = await post("/item1", {
      ...base,
      lendable: "1",
      quantity: "5",
      maxRequestLimited: "1",
      maxRequestQuantity: "6",
    });
    expect(res.status).toBe(422);
    expect(updateCalls.find((c) => c.table === lendingItems)).toBeUndefined();
    expect(await res.text()).toContain(t("lending.loans.error.invalidQuantity"));
  });
});

describe("GET /map", () => {
  const located = (o: Record<string, unknown> = {}) =>
    makeItem({ latitude: "49.5", longitude: "11.2", ...o });
  const markersOf = (html: string) =>
    JSON.parse(
      html
        .match(/data-markers="([^"]*)"/)![1]
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&"),
    );

  it("renders markers with popup, status and icon", async () => {
    itemsFindManyResult = [
      located({
        id: "a",
        name: "Pumpe",
        locationText: "Halle 1",
        tags: [{ tag: "Fahrzeug" }, { tag: "Halle 2" }],
        numbers: [{ number: "N1" }, { number: "N2" }],
        inspections: [
          { id: "i1", name: "Jahresprüfung", dueDate: "2000-01-01" },
          { id: "i2", name: "Sichtprüfung", dueDate: "2999-01-01" },
          { id: "i3", name: "Erledigt", dueDate: null },
        ],
      }),
    ];
    const html = await (await inventoryRoutes.request("/map")).text();
    const [m] = markersOf(html);
    expect(m).toMatchObject({ id: "a", name: "Pumpe", lat: 49.5, lng: 11.2, status: "overdue" });
    expect(m.icon).toContain("icon-[tabler--");
    expect(m.popup).toContain('href="/inventory/a"');
    expect(m.popup).toContain("Halle 1");
    expect(m.popup).toContain("N1 +1");
    expect(m.popup).toContain("Jahresprüfung");
    expect(m.popup).toContain("badge-error");
    expect(html).not.toContain("inventory.map.");
  });

  it("filters markers by due status", async () => {
    itemsFindManyResult = [
      located({ id: "a", inspections: [{ id: "i1", name: "J", dueDate: "2000-01-01" }] }),
      located({ id: "b" }),
    ];
    expect(
      markersOf(await (await inventoryRoutes.request("/map?due=overdue")).text()).map(
        (m: { id: string }) => m.id,
      ),
    ).toEqual(["a"]);
    expect(markersOf(await (await inventoryRoutes.request("/map")).text())).toHaveLength(2);
  });

  it("omits the badge and optional rows when there is no due inspection", async () => {
    itemsFindManyResult = [located({ id: "b", name: "Helm" })];
    const [m] = markersOf(await (await inventoryRoutes.request("/map")).text());
    expect(m.status).toBe("none");
    expect(m.popup).not.toContain("badge-");
    expect(m.popup).not.toContain('text-sm">');
  });

  it("links to the list for items without coordinates and keeps the tag filter", async () => {
    itemsFindManyResult = [
      located({ id: "a", tags: [{ tag: "Fahrzeug" }] }),
      makeItem({ id: "c", name: "Ohne", enabledFields: ["location"], tags: [{ tag: "Fahrzeug" }] }),
    ];
    const html = await (await inventoryRoutes.request("/map?tag=Fahrzeug")).text();
    expect(markersOf(html)).toHaveLength(1);
    expect(html).toMatch(/href="\/inventory\?[^"]*nocoords=1/);
    expect(html).toMatch(/href="\/inventory\?[^"]*tag=Fahrzeug/);
  });

  it("hides the no-coordinates notice when every item has coordinates", async () => {
    itemsFindManyResult = [located()];
    const html = await (await inventoryRoutes.request("/map")).text();
    expect(html).not.toContain("nocoords=1");
  });
});

describe("GET /:id/edit lendable checkbox", () => {
  it("is editable for lending:manage and read-only (disabled) otherwise", async () => {
    itemsFindFirstResult = makeItem();
    currentUser = lendingManager();
    const editable = await (await inventoryRoutes.request("/item1/edit")).text();
    expect(editable).toContain('name="lendable"');
    expect(editable).not.toMatch(/name="lendable"[^>]*disabled/);

    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:manage", "lending:read"]),
      disabled: false,
    };
    const readonly = await (await inventoryRoutes.request("/item1/edit")).text();
    expect(readonly).toMatch(/name="lendable"[^>]*disabled/);
  });

  it("renders the saved maxRequestQuantity of a batch item", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem({ quantity: 5 });
    lendingItemFindFirstResult = {
      id: "li1",
      individualTracking: false,
      publicRequestable: false,
      publicDescription: null,
      maxRequestQuantity: 3,
      timesRequired: false,
    };
    const html = await (await inventoryRoutes.request("/item1/edit")).text();
    expect(html).toMatch(/name="maxRequestLimited"[^>]*checked/);
    expect(html).toMatch(/name="maxRequestQuantity"[^>]*value="3"/);
    expect(html).not.toMatch(/id="max-request-quantity"[^>]*hidden/);
  });

  it("is locked while loans exist", async () => {
    currentUser = lendingManager();
    itemsFindFirstResult = makeItem();
    lendingItemFindFirstResult = { id: "li1" };
    lendingLoanFindFirstResult = { id: "loan1" };
    const html = await (await inventoryRoutes.request("/item1/edit")).text();
    expect(html).toMatch(/name="lendable"[^>]*disabled/);
    expect(html).toContain('type="hidden" name="lendable"');
  });
});

describe("GET / lending columns", () => {
  it("shows availability, 'Verleihen' action and the lendable filter", async () => {
    currentUser = lendingManager();
    itemsFindManyResult = [
      makeItem({ id: "a", name: "Verleihbar", quantity: 3 }),
      makeItem({ id: "b", name: "Normal" }),
    ];
    lendingItemsFindManyResult = [
      { id: "li1", inventoryItemId: "a", individualTracking: false, loans: [] },
    ];
    const html = await (await inventoryRoutes.request("/")).text();
    expect(html).toContain("3 verfügbar");
    expect(html).toContain("/inventory/lending/loans/new?item=li1");

    const filtered = await (await inventoryRoutes.request("/?status=lendable")).text();
    expect(filtered).toContain("Verleihbar");
    expect(filtered).not.toContain("Normal");
  });

  it("shows the public badge only for publicRequestable items", async () => {
    currentUser = lendingManager();
    itemsFindManyResult = [
      makeItem({ id: "a", name: "Oeffentlich", quantity: 3 }),
      makeItem({ id: "b", name: "Intern", quantity: 3 }),
    ];
    lendingItemsFindManyResult = [
      {
        id: "li1",
        inventoryItemId: "a",
        individualTracking: false,
        publicRequestable: true,
        loans: [],
      },
      {
        id: "li2",
        inventoryItemId: "b",
        individualTracking: false,
        publicRequestable: false,
        loans: [],
      },
    ];
    const html = await (await inventoryRoutes.request("/")).text();
    expect(html.split("Oeffentlich")[1].slice(0, 500)).toContain("öffentlich");
    expect(html.split("Intern")[1].slice(0, 500)).not.toContain("öffentlich");
  });

  it("hides lending UI without lending:read", async () => {
    itemsFindManyResult = [makeItem()];
    const html = await (await inventoryRoutes.request("/")).text();
    expect(html).not.toContain("verfügbar");
    expect(html).not.toContain("loans/new");
  });
});

// ── Inspections overview ─────────────────────────────────────────────────────

describe("GET /inspections", () => {
  it("keeps range/rel/dir in the filter form and presets only set the field", async () => {
    itemsFindManyResult = [
      makeItem({
        id: "a",
        name: "TÜV fällig",
        inspections: [
          { id: "p1", name: "HU", intervalMonths: null, inspectedAt: null, dueDate: "2000-01-01" },
        ],
      }),
    ];
    const html = (
      await (
        await inventoryRoutes.request("/inspections?inspection=HU&range=rel&rel=P6M&dir=future")
      ).text()
    ).replace(/&amp;/g, "&");
    expect(html).toMatch(/<input type="hidden" name="range" value="rel"(?![^>]*disabled)/);
    expect(html).toMatch(/<input type="hidden" name="rel" value="P6M"(?![^>]*disabled)/);
    expect(html).toMatch(
      /<input type="checkbox" class="checkbox checkbox-sm" name="inspection" value="HU" checked/,
    );
    // Im Dialog setzt ein Preset nur das Feld (Button, kein Link); rel/dir werden clientseitig deaktiviert.
    expect(html).toContain('data-qrf-preset="3m"');
    expect(html).not.toMatch(/href="[^"]*range=3m/);
  });

  it("marks an overdue item", async () => {
    itemsFindManyResult = [
      makeItem({
        id: "a",
        name: "TÜV fällig",
        inspections: [
          { id: "p1", name: "HU", intervalMonths: null, inspectedAt: null, dueDate: "2000-01-01" },
        ],
      }),
    ];
    const res = await inventoryRoutes.request("/inspections?start=1999-01-01&end=2100-01-01");
    const html = await res.text();
    expect(html).toContain("TÜV fällig");
    expect(html).toContain("überfällig");
  });

  it("shows an overdue item even outside the selected date range", async () => {
    itemsFindManyResult = [
      makeItem({
        id: "a",
        name: "TÜV fällig",
        inspections: [
          { id: "p1", name: "HU", intervalMonths: null, inspectedAt: null, dueDate: "2000-01-01" },
        ],
      }),
    ];
    // No start/end query params → route defaults to today..+12 months, which
    // would otherwise hide this item entirely.
    const res = await inventoryRoutes.request("/inspections");
    const html = await res.text();
    expect(html).toContain("TÜV fällig");
    expect(html).toContain("überfällig");
  });
});

describe("GET /inspections history", () => {
  const rec = (id: string, inspectedAt: string) => ({
    id,
    inspectionId: "p1",
    inspectedAt,
    result: "passed",
    inspectorPersonId: null,
    recordedBy: "u",
    note: null,
    createdAt: new Date(),
    inspector: null,
    recorder: null,
    inspection: { name: "HU", item: { id: "a", name: "LF 10" } },
  });
  const open = { id: "p1", name: "HU", intervalMonths: null, inspectedAt: null };

  it("orders overdue, upcoming ascending, done descending and links item and record", async () => {
    itemsFindManyResult = [
      makeItem({
        id: "a",
        name: "LF 10",
        inspections: [
          { ...open, id: "p1", dueDate: "2099-01-01" },
          { ...open, id: "p2", name: "UVV", dueDate: "2000-01-01" },
          { ...open, id: "p3", name: "Funk", dueDate: "2098-01-01" },
        ],
      }),
    ];
    inspectionRecordsFindManyResult = [rec("r1", "2024-01-01"), rec("r2", "2025-01-01")];
    const html = await (
      await inventoryRoutes.request("/inspections?range=custom&start=1990-01-01&end=2100-12-31")
    ).text();
    const pos = ["überfällig", "2098", "2099", "01.01.2025", "01.01.2024"].map((s) =>
      html.indexOf(s, html.indexOf("<tbody")),
    );
    expect(pos.every((p) => p > 0)).toBe(true);
    expect([...pos].sort((x, y) => x - y)).toEqual(pos);
    expect(html).toContain('href="/inventory/a/inspections/r2"');
    expect(html).toContain('href="/inventory/a"');
  });

  it("status filter hides the other part", async () => {
    itemsFindManyResult = [
      makeItem({ id: "a", name: "LF 10", inspections: [{ ...open, dueDate: "2099-01-01" }] }),
    ];
    inspectionRecordsFindManyResult = [rec("r1", "2024-01-01")];
    const q = "range=custom&start=1990-01-01&end=2100-12-31";
    const done = await (await inventoryRoutes.request(`/inspections?${q}&status=done`)).text();
    expect(done).toContain("/inspections/r1");
    expect(done).not.toContain("Anstehend</td>");
    const up = await (await inventoryRoutes.request(`/inspections?${q}&status=upcoming`)).text();
    expect(up).not.toContain("/inspections/r1");
    expect(up).toContain("Anstehend</td>");
  });

  it("shows empty state", async () => {
    itemsFindManyResult = [];
    expect(await (await inventoryRoutes.request("/inspections")).text()).toContain(
      "Keine Prüfungen im gewählten Zeitraum.",
    );
  });
});

describe("inspection types", () => {
  const insp = (id: string, name: string, dueDate: string | null) => ({
    id,
    name,
    intervalMonths: 12,
    inspectedAt: null,
    dueDate,
  });

  it("lists one row per due inspection with its name", async () => {
    itemsFindManyResult = [
      makeItem({
        id: "a",
        name: "LF 10",
        inspections: [
          insp("p1", "HU", "2000-01-01"),
          insp("p2", "UVV-Prüfung", "2000-02-01"),
          insp("p3", "Funk", null),
        ],
      }),
    ];
    const html = await (await inventoryRoutes.request("/inspections")).text();
    expect(html).toContain("UVV-Prüfung");
    expect(html.match(/href="\/inventory\/a"/g)?.length).toBe(2);
  });

  it("shows the earliest open due in the inventory list with a +N badge", async () => {
    itemsFindManyResult = [
      makeItem({
        id: "a",
        name: "LF 10",
        inspections: [insp("p1", "HU", "2030-05-01"), insp("p2", "UVV-Prüfung", "2030-02-01")],
      }),
    ];
    const html = await (await inventoryRoutes.request("/")).text();
    expect(html).toContain("UVV-Prüfung");
    expect(html).toContain("+1");
  });

  it("filters the inventory list by inspection name and by overdue", async () => {
    itemsFindManyResult = [
      makeItem({ id: "a", name: "Alt", inspections: [insp("p1", "HU", "2000-01-01")] }),
      makeItem({ id: "b", name: "Neu", inspections: [insp("p2", "HU", "2099-01-01")] }),
      makeItem({ id: "c", name: "Ohne", inspections: [insp("p3", "Druckprüfung", "2000-01-01")] }),
    ];
    const html = await (await inventoryRoutes.request("/?inspection=HU&due=overdue")).text();
    expect(html).toContain(">Alt<");
    expect(html).not.toContain(">Neu<");
    expect(html).not.toContain(">Ohne<");
  });

  it("creates inspections with a new item, ignoring blank rows", async () => {
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      body: formBody({
        name: "LF",
        enabledFields: "inspection",
        insp_id: ["", ""],
        insp_name: ["HU", ""],
        insp_interval: ["24", ""],
        insp_last: ["", ""],
        insp_due: ["2027-01-01", ""],
      } as any),
    });
    expect(res.status).toBe(302);
    const call = insertCalls.find((c) => c.table === inventoryInspections)!;
    expect(call.values).toEqual([
      {
        inventoryItemId: "new-id",
        name: "HU",
        intervalMonths: 24,
        inspectedAt: null,
        dueDate: "2027-01-01",
      },
    ]);
  });

  it("rejects an invalid inspection row and re-renders the form", async () => {
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      body: formBody({
        name: "LF",
        enabledFields: "inspection",
        insp_id: "",
        insp_name: "",
        insp_interval: "5",
        insp_last: "",
        insp_due: "",
      } as any),
    });
    expect(res.status).toBe(422);
    expect(insertCalls.find((c) => c.table === inventoryInspections)).toBeUndefined();
  });

  it("shows the Prüfartvorlagen view and title switch on /inspections only with inventory:configure", async () => {
    const own = currentUser;
    try {
      currentUser = { id: "u1", permissions: new Set(["inventory:read"]), disabled: false };
      const plain = await (await inventoryRoutes.request("/inspections?view=templates")).text();
      expect(plain).toContain("Keine Prüfungen im gewählten Zeitraum.");
      expect(plain).not.toContain("view=templates");
      currentUser = {
        id: "u1",
        permissions: new Set(["inventory:read", "inventory:configure"]),
        disabled: false,
      };
      const list = await (await inventoryRoutes.request("/inspections")).text();
      expect(list).toContain('href="/inventory/inspections?view=templates"');
      const tpl = await (await inventoryRoutes.request("/inspections?view=templates")).text();
      expect(tpl).toContain("Neue Vorlage");
      expect(tpl).not.toContain("Keine Prüfungen im gewählten Zeitraum.");
    } finally {
      currentUser = own;
    }
  });

  it("offers the configuration links in the item form (new tab) only with inventory:configure, and no gear in the list", async () => {
    const plain = await (await inventoryRoutes.request("/new?template=none")).text();
    expect(plain).not.toContain('href="/inventory/inspection-templates"');
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:manage", "inventory:configure"]),
      disabled: false,
    };
    const html = await (await inventoryRoutes.request("/new?template=none")).text();
    expect(html).toMatch(/href="\/inventory\?view=fields" target="_blank"/);
    expect(html).not.toContain('href="/inventory/inspection-templates"');
    expect(html).not.toContain('href="/inventory/templates"');
    expect(await (await inventoryRoutes.request("/")).text()).not.toContain("Freie Felder");
  });

  it("warns client-side before saving a due date earlier than the inspection date, server stays permissive", async () => {
    itemsFindFirstResult = makeItem({
      id: "item1",
      enabledFields: ["inspection"],
      inspections: [insp("p1", "HU", "2026-06-01")],
    });
    const html = await (await inventoryRoutes.request("/item1")).text();
    expect(html).toContain(t("inventory.inspection.dueBeforeDoneConfirm").slice(0, 20));
    inspectionFindFirstResult = {
      id: "p1",
      inventoryItemId: "item1",
      intervalMonths: 12,
      dueDate: "2026-06-01",
    };
    itemsFindFirstResult = { retiredAt: null };
    expect(
      (
        await inventoryRoutes.request("/item1/inspections/p1/done", {
          method: "POST",
          body: formBody({ inspectedAt: "2026-05-20", dueDate: "2026-05-01" }),
        })
      ).status,
    ).toBe(302);
    expect(updateCalls.at(-1)!.set).toEqual({ inspectedAt: "2026-05-20", dueDate: "2026-05-01" });
  });

  it("renames swapped inspections via a temporary name first", async () => {
    itemsFindFirstResult = makeItem({
      id: "item1",
      enabledFields: ["inspection"],
      inspections: [insp("p1", "A", null), insp("p2", "B", null)],
    });
    const res = await inventoryRoutes.request("/item1", {
      method: "POST",
      body: formBody({
        name: "LF",
        enabledFields: "inspection",
        insp_id: ["p1", "p2"],
        insp_name: ["B", "A"],
        insp_interval: ["", ""],
        insp_last: ["", ""],
        insp_due: ["", ""],
      } as any),
    });
    expect(res.status).toBe(302);
    const sets = updateCalls.filter((c) => c.table === inventoryInspections).map((c) => c.set.name);
    expect(sets).toEqual(["__tmp_p1", "__tmp_p2", "B", "A"]);
  });

  it("blocks removing an inspection type that already has recorded inspections", async () => {
    itemsFindFirstResult = makeItem({
      id: "item1",
      enabledFields: ["inspection"],
      inspections: [insp("p1", "HU", null)],
    });
    selectDistinctWhereResult = [{ id: "p1" }];
    const res = await inventoryRoutes.request("/item1", {
      method: "POST",
      body: formBody({
        name: "LF",
        enabledFields: "inspection",
        insp_id: "",
        insp_name: "",
        insp_interval: "",
        insp_last: "",
        insp_due: "",
      } as any),
    });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain(t("inventory.form.inspectionHasRecords", { name: "HU" }));
    expect(deleteCalls.find((c) => c.table === inventoryInspections)).toBeUndefined();
  });

  it("allows removing an inspection type without recorded inspections", async () => {
    itemsFindFirstResult = makeItem({
      id: "item1",
      enabledFields: ["inspection"],
      inspections: [insp("p1", "HU", null)],
    });
    selectDistinctWhereResult = [];
    const res = await inventoryRoutes.request("/item1", {
      method: "POST",
      body: formBody({
        name: "LF",
        enabledFields: "inspection",
        insp_id: "",
        insp_name: "",
        insp_interval: "",
        insp_last: "",
        insp_due: "",
      } as any),
    });
    expect(res.status).toBe(302);
    expect(deleteCalls.find((c) => c.table === inventoryInspections)).toBeDefined();
  });

  it("names a duplicate inspection collision instead of blaming the inventory number", async () => {
    transaction.mockRejectedValueOnce({
      code: "23505",
      constraint: "inventory_inspections_item_name_idx",
    });
    const res = await inventoryRoutes.request("/", {
      method: "POST",
      body: formBody({
        name: "LF",
        enabledFields: "inspection",
        insp_id: "",
        insp_name: "HU",
        insp_interval: "",
        insp_last: "",
        insp_due: "",
      } as any),
    });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain(t("inventory.form.inspectionError.duplicate"));
    expect(html).not.toContain(t("inventory.form.numberRace"));
  });

  describe("POST /:id/inspections/:inspectionId/done", () => {
    const post = (fields: Record<string, string>) =>
      inventoryRoutes.request("/item1/inspections/p1/done", {
        method: "POST",
        body: formBody(fields),
      });

    it("404s for an unknown inspection", async () => {
      expect((await post({ inspectedAt: "2026-01-01" })).status).toBe(404);
    });

    it("anchors the new due date on the old one", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      await post({ inspectedAt: "2026-05-20" });
      expect(updateCalls.find((c) => c.table === inventoryInspections)!.set).toEqual({
        inspectedAt: "2026-05-20",
        dueDate: "2027-06-01",
      });
    });

    it("takes the overridden due date and clears it without an interval", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      await post({ inspectedAt: "2026-05-20", dueDate: "2027-01-15" });
      expect(updateCalls.at(-1)!.set).toEqual({ inspectedAt: "2026-05-20", dueDate: "2027-01-15" });
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: null,
        dueDate: "2026-06-01",
      };
      await post({ inspectedAt: "2026-05-20", dueDate: "2027-01-15" });
      expect(updateCalls.at(-1)!.set).toEqual({ inspectedAt: "2026-05-20", dueDate: null });
    });

    it("refuses a retired item", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      itemsFindFirstResult = { retiredAt: "2026-01-01" };
      await post({ inspectedAt: "2026-05-20" });
      expect(updateCalls.find((c) => c.table === inventoryInspections)).toBeUndefined();
    });

    it("records a passed inspection with inspector and note, and sets the new due date", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      await post({
        inspectedAt: "2026-05-20",
        result: "passed",
        inspectorPersonId: "person1",
        note: "ok",
      });
      const record = insertCalls.find((c) => c.table === inventoryInspectionRecords)!;
      expect(record.values).toMatchObject({
        inspectionId: "p1",
        inspectedAt: "2026-05-20",
        result: "passed",
        inspectorPersonId: "person1",
        note: "ok",
        recordedBy: "u1",
      });
      expect(updateCalls.find((c) => c.table === inventoryInspections)!.set).toEqual({
        inspectedAt: "2026-05-20",
        dueDate: "2027-06-01",
      });
    });

    it("keeps the due date unchanged on a failed inspection, even with an override", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      await post({ inspectedAt: "2026-05-20", result: "failed", dueDate: "2026-05-01" });
      expect(insertCalls.find((c) => c.table === inventoryInspectionRecords)!.values).toMatchObject(
        { result: "failed" },
      );
      expect(updateCalls.find((c) => c.table === inventoryInspections)!.set).toEqual({
        inspectedAt: "2026-05-20",
        dueDate: "2026-06-01",
      });
    });

    it("only inserts the record for a backdated entry (Nachtrag), the cache stays untouched", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      selectWhereResult = [{ at: "2026-06-01" }];
      await post({ inspectedAt: "2026-03-01", result: "passed" });
      expect(insertCalls.find((c) => c.table === inventoryInspectionRecords)).toBeDefined();
      expect(updateCalls.find((c) => c.table === inventoryInspections)).toBeUndefined();
    });

    it("allows several inspections of the same inspection type on the same day", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: null,
        dueDate: null,
      };
      await post({ inspectedAt: "2026-05-20", result: "failed" });
      await post({ inspectedAt: "2026-05-20", result: "passed" });
      expect(insertCalls.filter((c) => c.table === inventoryInspectionRecords)).toHaveLength(2);
    });

    it("rejects an unknown inspector person", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      personFindFirstResult = undefined;
      await post({ inspectedAt: "2026-05-20", inspectorPersonId: "nope" });
      expect(insertCalls.find((c) => c.table === inventoryInspectionRecords)).toBeUndefined();
    });

    it("rejects a future inspection date", async () => {
      inspectionFindFirstResult = {
        id: "p1",
        inventoryItemId: "item1",
        intervalMonths: 12,
        dueDate: "2026-06-01",
      };
      await post({ inspectedAt: "2999-01-01" });
      expect(updateCalls.find((c) => c.table === inventoryInspections)).toBeUndefined();
    });
  });
});

// ── search-members ───────────────────────────────────────────────────────────

describe("GET /search-members", () => {
  it("only returns aktiv/jugend members matching the query", async () => {
    membersFindManyResult = [
      {
        id: "m1",
        exitDate: null,
        deathDate: null,
        person: { firstName: "Anna", lastName: "Aktiv", birthDate: "1990-01-01" },
        assignments: [{ to: null, role: { grantsActiveStatus: true } }],
      },
      {
        id: "m2",
        exitDate: "2020-01-01",
        deathDate: null,
        person: { firstName: "Anna", lastName: "Archiviert", birthDate: "1990-01-01" },
        assignments: [],
      },
    ];
    const res = await inventoryRoutes.request("/search-members?q=anna");
    const html = await res.text();
    expect(html).toContain("Aktiv");
    expect(html).not.toContain("Archiviert");
  });

  it("returns nothing for a too-short query", async () => {
    const res = await inventoryRoutes.request("/search-members?q=a");
    const html = await res.text();
    expect(html).toBe("");
  });

  it("shows a no-results message when nothing matches", async () => {
    membersFindManyResult = [];
    const res = await inventoryRoutes.request("/search-members?q=xyz");
    const html = await res.text();
    expect(html).toContain("Keine Treffer");
  });
});

// ── New / edit pages ─────────────────────────────────────────────────────

describe("GET /new", () => {
  const tpl = { id: "t1", name: "Hydrant", enabledFields: ["location", "inspection", "bogus"] };

  it("starts with the template choice, including 'Ohne Vorlage'", async () => {
    itemTemplatesFindManyResult = [
      {
        id: "t2",
        name: "PSA",
        description: "Persönliche Schutzausrüstung",
        enabledFields: [],
        fieldDefs: [],
        inspections: [],
      },
      {
        ...tpl,
        description: null,
        fieldDefs: [{ fieldDef: { archived: false } }, { fieldDef: { archived: true } }],
        inspections: [{}, {}],
      },
    ];
    const html = await (await inventoryRoutes.request("/new")).text();
    expect(html).toContain('href="/inventory/new?template=t1"');
    expect(html).toContain('href="/inventory/new?template=t2"');
    expect(html).toContain('href="/inventory/new?template=none"');
    expect(html.indexOf("Hydrant")).toBeLessThan(html.indexOf("PSA"));
    expect(html.indexOf("template=none")).toBeLessThan(html.indexOf("template=t1"));
    expect(html).toContain("3 Felder · 2 Prüfungen"); // 2 gültige feste (bogus zählt nicht) + 1 freies, 2 Prüfungen
    expect(html).toContain("Persönliche Schutzausrüstung");
    expect(html).not.toContain('name="name"');
    expect(html).not.toContain('name="category"');
  });

  it("skips the choice when there are no templates", async () => {
    itemTemplatesFindManyResult = [];
    const res = await inventoryRoutes.request("/new");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/inventory/new?template=none");
  });

  it("renders the empty form without a template", async () => {
    const html = await (await inventoryRoutes.request("/new?template=none")).text();
    expect(html).toContain("Neuer Gegenstand");
    expect(html).toContain('name="name"');
    expect(html).not.toMatch(/name="enabledFields"[^>]*checked/);
    expect(html).not.toContain('name="category"');
    expect(html).not.toContain("inventory-category-select");
  });

  it("copies fields, free fields, inspections and the template name as tag into the form", async () => {
    itemTemplateFindFirstResult = {
      ...tpl,
      fieldDefs: [
        {
          fieldDef: {
            id: "f1",
            name: "Hydrantentyp",
            type: "select",
            options: ["Unterflur"],
            archived: false,
          },
        },
        { fieldDef: { id: "f2", name: "Alt", type: "text", options: null, archived: true } },
      ],
      inspections: [{ inspectionTemplate: { name: "Jahresprüfung", defaultIntervalMonths: 12 } }],
    };
    fieldDefsFindManyResult = [
      { id: "f1", name: "Hydrantentyp", type: "select", options: ["Unterflur"], archived: false },
      { id: "f2", name: "Alt", type: "text", options: null, archived: true },
    ];
    const html = await (await inventoryRoutes.request("/new?template=t1")).text();
    expect(html).toMatch(/name="enabledFields" value="location" checked/);
    expect(html).toMatch(/name="enabledFields" value="inspection" checked/);
    expect(html).not.toMatch(/name="enabledFields" value="quantity"[^>]*checked/);
    expect(html).toMatch(/name="freeFields" value="f1" checked/);
    expect(html).not.toMatch(/name="freeFields" value="f2"/);
    expect(html).toMatch(/name="insp_name"[^>]*value="Jahresprüfung"/);
    expect(html).toMatch(/name="insp_interval"[^>]*value="12"/);
    expect(html).toMatch(/name="tags"[^>]*value="Hydrant"/);
    expect(html).not.toContain("template_id");
  });

  it("falls back to the choice for an unknown template", async () => {
    const res = await inventoryRoutes.request("/new?template=missing");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/inventory/new");
  });
});

describe("GET /:id/edit", () => {
  it("404s for an unknown item", async () => {
    itemsFindFirstResult = undefined;
    const res = await inventoryRoutes.request("/missing/edit");
    expect(res.status).toBe(404);
  });

  it("renders the ppe assignment picker with the current member pre-filled", async () => {
    itemsFindFirstResult = makeItem({
      serials: [{ serial: "SN-1" }],
      assignments: [
        {
          id: "a1",
          inventoryItemId: "item1",
          memberId: "m1",
          quantity: 1,
          member: { id: "m1", person: { firstName: "Anna", lastName: "Bauer" } },
        },
      ],
    });
    const html = await (await inventoryRoutes.request("/item1/edit")).text();
    expect(html).toContain("Anna Bauer");
    expect(html).not.toContain("Ausmustern");
    expect(await (await inventoryRoutes.request("/item1")).text()).toContain("Ausmustern");
  });

  it("shows the reactivate action and retired notice for a retired item", async () => {
    itemsFindFirstResult = makeItem({ retiredAt: "2026-01-05", retiredReason: "defekt" });
    const res = await inventoryRoutes.request("/item1");
    const html = await res.text();
    expect(html).toContain("Ausmusterung rückgängig");
    expect(html).toContain("defekt");
  });
});

describe("POST /:id", () => {
  it("404s for an unknown item", async () => {
    itemsFindFirstResult = undefined;
    const res = await inventoryRoutes.request("/missing", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "X" }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects an invalid update and re-renders the form", async () => {
    itemsFindFirstResult = makeItem();
    const res = await inventoryRoutes.request("/item1", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "" }),
    });
    expect(res.status).toBe(422);
  });

  it("updates an item and replaces its tags", async () => {
    itemsFindFirstResult = makeItem({ tags: [{ tag: "alt" }] });
    const res = await inventoryRoutes.request("/item1", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formBody({ name: "TSF-W 2", tags: "neu" }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls[0].table).toBe(inventoryItems);
    expect(deleteCalls[0].table).toBe(inventoryItemTags);
    expect(insertCalls[0].table).toBe(inventoryItemTags);
    expect(insertCalls[0].values).toEqual([{ inventoryItemId: "item1", tag: "neu" }]);
  });
});

// ── Inventarnummern ──────────────────────────────────────────────────────────

describe("inventory numbers", () => {
  it("saves numbers, dropping duplicates and keeping commas/spaces", async () => {
    const res = await post("/", {
      name: "Helm",
      quantity: "3",
      enabledFields: ["quantity", "numbers"],
      numbers: ["00 211 504", "FW_12/a, x", "00 211 504"],
    });
    expect(res.status).toBe(302);
    const ins = insertCalls.find((c) => c.table === inventoryItemNumbers)!;
    expect(ins.values).toEqual([
      { inventoryItemId: "new-id", number: "00 211 504" },
      { inventoryItemId: "new-id", number: "FW_12/a, x" },
    ]);
  });

  it("rejects more numbers than quantity", async () => {
    const res = await post("/", {
      name: "Helm",
      quantity: "1",
      enabledFields: ["quantity", "numbers"],
      numbers: ["A", "B"],
    });
    expect(res.status).toBe(422);
    expect(insertCalls.length).toBe(0);
  });

  it("rejects control characters and >100 chars", async () => {
    expect(
      (await post("/", { name: "H", enabledFields: "numbers", numbers: "a\u0007b" })).status,
    ).toBe(422);
    expect(
      (await post("/", { name: "H", enabledFields: "numbers", numbers: "x".repeat(101) })).status,
    ).toBe(422);
  });

  it("rejects a number taken by another item, marking archived ones", async () => {
    numbersFindManyResult = [
      {
        number: "A1",
        inventoryItemId: "other",
        item: { name: "Alt-Helm", retiredAt: "2024-01-01" },
      },
    ];
    const res = await post("/", { name: "Helm", enabledFields: "numbers", numbers: "A1" });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain("A1");
    expect(html).toContain("Alt-Helm");
    expect(html).toContain("(archiviert)");
  });

  it("allows the item's own numbers on update and replaces them", async () => {
    itemsFindFirstResult = makeItem({ numbers: [{ number: "A1" }] });
    numbersFindManyResult = [
      { number: "A1", inventoryItemId: "item1", item: { name: "x", retiredAt: null } },
    ];
    const res = await post("/item1", { name: "Helm", numbers: "A1" });
    expect(res.status).toBe(302);
    expect(deleteCalls.some((c) => c.table === inventoryItemNumbers)).toBe(true);
  });

  it("rejects lowering quantity below the number count", async () => {
    itemsFindFirstResult = makeItem({});
    const res = await post("/item1", {
      name: "Helm",
      quantity: "1",
      enabledFields: ["quantity", "numbers"],
      numbers: ["A", "B"],
    });
    expect(res.status).toBe(422);
  });

  it("search q matches number, name and serial number", async () => {
    itemsFindManyResult = [
      makeItem({ id: "a", name: "Alpha", numbers: [{ number: "Zebra-1" }] }),
      makeItem({ id: "b", name: "Beta", serials: [{ serial: "SN-ZEBRA" }] }),
      makeItem({ id: "c", name: "Gamma" }),
    ];
    const html = await (await inventoryRoutes.request("/?q=zebra")).text();
    expect(html).toContain("Alpha");
    expect(html).toContain("Beta");
    expect(html).not.toContain("Gamma");
  });

  it("detail view shows numbers", async () => {
    currentUser = { ...currentUser, permissions: new Set(["inventory:read"]) };
    itemsFindFirstResult = makeItem({ numbers: [{ number: "N-10" }, { number: "N-2" }] });
    const html = await (await inventoryRoutes.request("/item1")).text();
    currentUser = { ...currentUser, permissions: new Set(["inventory:read", "inventory:manage"]) };
    expect(html).toContain("N-10");
    expect(html.indexOf("N-2")).toBeLessThan(html.indexOf("N-10"));
  });
});

describe("detail view serial number", () => {
  it("shows serial number for a single scba item", async () => {
    currentUser = { ...currentUser, permissions: new Set(["inventory:read"]) };
    itemsFindFirstResult = makeItem({ serials: [{ serial: "SN-4711" }], quantity: 1 });
    const html = await (await inventoryRoutes.request("/item1")).text();
    currentUser = { ...currentUser, permissions: new Set(["inventory:read", "inventory:manage"]) };
    expect(html).toContain("Seriennummer");
    expect(html).toContain("SN-4711");
  });
});

describe("free fields", () => {
  const def = {
    id: "d1",
    name: "Nennweite",
    type: "select",
    options: ["DN 80", "DN 100"],
    archived: false,
  };

  it("stores the value of a selected free field", async () => {
    fieldDefsFindManyResult = [def];
    const res = await post("/", { name: "Hydrant", freeFields: "d1", ff_d1: "DN 80" });
    expect(res.status).toBe(302);
    expect(insertCalls.find((c) => c.table === inventoryFieldValues)?.values).toEqual([
      { inventoryItemId: "new-id", fieldDefId: "d1", value: "DN 80" },
    ]);
  });

  it("rejects a value outside the options", async () => {
    fieldDefsFindManyResult = [def];
    const res = await post("/", { name: "Hydrant", freeFields: "d1", ff_d1: "DN 5" });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain(
      t("inventory.form.freeFieldInvalid", { fields: "Nennweite" }),
    );
  });

  it("ignores a newly selected archived field", async () => {
    fieldDefsFindManyResult = [{ ...def, archived: true }];
    const res = await post("/", { name: "Hydrant", freeFields: "d1", ff_d1: "DN 80" });
    expect(res.status).toBe(302);
    expect(insertCalls.some((c) => c.table === inventoryFieldValues)).toBe(false);
  });

  it("blocks deselecting a free field that still has a value", async () => {
    fieldDefsFindManyResult = [def];
    fieldValuesFindManyResult = [{ fieldDefId: "d1", value: "DN 80" }];
    itemsFindFirstResult = makeItem({});
    const res = await post("/item1", { name: "Hydrant" });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain(
      t("inventory.form.freeFieldLocked", { fields: "Nennweite" }),
    );
  });

  it("allows deselecting an empty free field", async () => {
    fieldDefsFindManyResult = [def];
    fieldValuesFindManyResult = [{ fieldDefId: "d1", value: null }];
    itemsFindFirstResult = makeItem({});
    expect((await post("/item1", { name: "Hydrant" })).status).toBe(302);
  });
});

describe("enabled fields lock", () => {
  it("rejects deselecting a field that still holds data", async () => {
    itemsFindFirstResult = makeItem({ enabledFields: ["numbers"], numbers: [{ number: "A1" }] });
    const res = await post("/item1", { name: "Helm" });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain(
      t("inventory.form.fieldLocked", { fields: t("inventory.field.numbers") }),
    );
    // the blocked field stays selected so the user can empty it
    expect(html).toMatch(
      /name="enabledFields"[^>]*value="numbers"[^>]*checked|name="enabledFields"[^>]*checked[^>]*value="numbers"/,
    );
    expect(updateCalls.some((c) => c.table === inventoryItems)).toBe(false);
  });

  it("allows deselecting an empty field", async () => {
    itemsFindFirstResult = makeItem({ enabledFields: ["serials"] });
    const res = await post("/item1", { name: "Helm" });
    expect(res.status).toBe(302);
  });
});

describe("serial numbers", () => {
  it("saves one serial per piece for a batch", async () => {
    const res = await post("/", {
      name: "Pager",
      quantity: "3",
      enabledFields: ["quantity", "serials"],
      serials: ["S1", "S2", "S1"],
    });
    expect(res.status).toBe(302);
    const ins = insertCalls.find((c) => c.table === inventoryItemSerials)!;
    expect(ins.values).toEqual([
      { inventoryItemId: "new-id", serial: "S1" },
      { inventoryItemId: "new-id", serial: "S2" },
    ]);
  });

  it("rejects more serials than quantity", async () => {
    const res = await post("/", {
      name: "Pager",
      quantity: "1",
      enabledFields: ["quantity", "serials"],
      serials: ["S1", "S2"],
    });
    expect(res.status).toBe(422);
  });

  it("ignores serials without the serials field", async () => {
    await post("/", { name: "TSF", serials: "S1" });
    expect(insertCalls.some((c) => c.table === inventoryItemSerials)).toBe(false);
  });

  it("replaces serials on update", async () => {
    itemsFindFirstResult = makeItem();
    const res = await post("/item1", { name: "Pager", quantity: "2", serials: ["A", "B"] });
    expect(res.status).toBe(302);
    expect(deleteCalls.some((c) => c.table === inventoryItemSerials)).toBe(true);
  });
});

describe("race on unique number", () => {
  it("returns 422 instead of 500 on unique violation", async () => {
    transaction.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "23505" }));
    const res = await post("/", { name: "Helm", numbers: "A1" });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("anderweitig vergeben");
  });
  it("rethrows other errors", async () => {
    transaction.mockRejectedValueOnce(new Error("boom"));
    const res = await post("/", { name: "Helm" });
    expect(res.status).toBe(500);
  });
});

describe("GET /:id location section", () => {
  const view = async (o: Record<string, unknown>) => {
    itemsFindFirstResult = makeItem(o);
    return (await inventoryRoutes.request("/item1")).text();
  };

  it("shows map, formatted coordinates, copy and open-in links with status colour", async () => {
    const html = await view({
      locationText: "Halle 1",
      latitude: "49.5",
      longitude: "11.2",
      inspections: [{ id: "i1", name: "P", dueDate: "2000-01-01" }],
    });
    expect(html).toContain("Halle 1");
    expect(html).toContain('id="location-view-map"');
    expect(html).toContain('data-status="overdue"');
    expect(html).toContain("49.500000");
    expect(html).toContain('data-url="49.500000, 11.200000"');
    expect(html).toContain("geo:49.5,11.2");
    expect(html).toContain("openstreetmap.org");
    expect(html).toContain("/inventory/map?focus=item1");
  });

  it("shows only the text without coordinates", async () => {
    const html = await view({ locationText: "Halle 1" });
    expect(html).toContain("Halle 1");
    expect(html).not.toContain("location-view-map");
    expect(html).not.toContain("focus=");
  });

  it("hides the map link for retired items", async () => {
    const html = await view({ latitude: "49.5", longitude: "11.2", retiredAt: "2024-01-01" });
    expect(html).toContain("location-view-map");
    expect(html).not.toContain("focus=");
  });
});

describe("GET /:id lending card", () => {
  const lending = (o: Record<string, unknown> = {}, loans: any[] = []) => ({
    id: "li1",
    individualTracking: false,
    publicRequestable: true,
    timesRequired: true,
    maxRequestQuantity: 3,
    publicDescription: "<p>Hallo</p>",
    loans,
    ...o,
  });
  const view = async (item: Record<string, unknown>, l: any, user = lendingManager()) => {
    currentUser = user;
    itemsFindFirstResult = makeItem(item);
    lendingItemFindFirstResult = l;
    return (await inventoryRoutes.request("/item1")).text();
  };
  const borrower = { firstName: "Max", lastName: "Muster" };

  it("shows availability, flags, request link and manageable open loans", async () => {
    const loans = [
      {
        id: "l1",
        quantity: 1,
        plannedFrom: "2000-01-01",
        plannedTo: "2000-01-02",
        returnedAt: null,
        pickedUpAt: null,
        borrower,
      },
      {
        id: "l2",
        quantity: 2,
        plannedFrom: null,
        plannedTo: null,
        returnedAt: null,
        pickedUpAt: "2000-01-01T10:00",
        borrower,
      },
      {
        id: "l3",
        quantity: 1,
        plannedFrom: "2000-01-01",
        plannedTo: "2000-01-02",
        returnedAt: "2000-01-02",
        borrower,
      },
    ];
    const html = await view({ quantity: 5 }, lending({}, loans));
    expect(html).toContain("/lend/li1");
    expect(html).toContain(t("inventory.lending.openForm"));
    expect(html).toContain(t("lend.form.timesRequired"));
    expect(html).toContain("/inventory/lending/loans/l1");
    expect(html).not.toContain("/inventory/lending/loans/l3");
    expect(html).toContain("(2×)");
    expect(html).toContain("Hallo");
    expect(html).toContain("3 / 5");
  });

  it("shows unavailable, no link and plain rows for read-only users", async () => {
    const loans = [
      {
        id: "l2",
        quantity: 1,
        plannedFrom: null,
        plannedTo: null,
        returnedAt: null,
        pickedUpAt: "2000-01-01T10:00",
        borrower,
      },
    ];
    const html = await view(
      { retiredAt: "2024-01-01" },
      lending({ individualTracking: true, publicDescription: null }, loans),
      { id: "u1", permissions: new Set(["inventory:read", "lending:read"]), disabled: false },
    );
    expect(html).toContain(t("inventory.lending.statusUnavailable"));
    expect(html).not.toContain("/lend/li1");
    expect(html).not.toContain("/inventory/lending/loans/l2");
  });

  it("shows empty state", async () => {
    const html = await view({}, lending({ publicRequestable: false }));
    expect(html).toContain(t("inventory.lending.noOpenLoans"));
    expect(html).toContain(t("inventory.lending.statusAvailable"));
  });
});

describe("GET /:id header and cards", () => {
  it("links the inspection badge, shows tags, identification and custom values", async () => {
    itemsFindFirstResult = makeItem({
      quantity: 2,
      tags: [{ tag: "Atemschutz" }],
      numbers: [{ number: "N1" }],
      serials: [{ serial: "S1" }],
      enabledFields: ["inspection"],
      inspections: [{ id: "i1", name: "P", dueDate: "2000-01-01" }],
      fieldValues: [
        { value: "1", fieldDef: { name: "B", type: "boolean" } },
        { value: "2020-01-02", fieldDef: { name: "A", type: "date" } },
      ],
    });
    const html = await (await inventoryRoutes.request("/item1")).text();
    expect(html).toContain('href="#inspections"');
    expect(html).toContain('id="inspections"');
    expect(html).toContain("Atemschutz");
  });
});

testDetailPageContract({
  name: "inventory",
  request: (path) => inventoryRoutes.request(path),
  idPath: "/item1",
  editPath: "/item1/edit",
  editHref: "/inventory/item1/edit",
  redirectLocation: "/inventory/item1",
  setPermissions: (perms) => {
    currentUser = { id: "u1", permissions: new Set(perms), disabled: false };
  },
  readPermissions: ["inventory:read"],
  writePermissions: ["inventory:read", "inventory:manage"],
  ensureRecord: () => {
    itemsFindFirstResult = makeItem();
  },
});

describe("Inspection record detail/edit/delete", () => {
  const rec = (over: any = {}) => ({
    id: "r1",
    inspectionId: "p1",
    inspectedAt: "2026-05-01",
    result: "passed",
    inspectorPersonId: null,
    note: null,
    recordedBy: "u1",
    inspection: { name: "TÜV", inventoryItemId: "item1" },
    inspector: null,
    recorder: { name: "Max" },
    ...over,
  });
  const base = "/item1/inspections/r1";

  it("shows detail with edit+delete for a normal record", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspect", "inventory:inspection:delete"]),
      disabled: false,
    };
    recordFindFirstResult = rec();
    itemsFindFirstResult = { name: "Zelt" };
    const html = await (await inventoryRoutes.request(base)).text();
    expect(html).toContain(`${base}/edit`);
    expect(html).toContain(`${base}/delete`);
  });

  it("returnTo: back link, edit/delete links, form and redirects keep the caller", async () => {
    const RT = "%2Finventory%2Finspections%3Fpage%3D2";
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspect", "inventory:inspection:delete"]),
      disabled: false,
    };
    recordFindFirstResult = rec();
    itemsFindFirstResult = { name: "Zelt" };
    const detail = await (await inventoryRoutes.request(`${base}?returnTo=${RT}`)).text();
    expect(detail).toContain('href="/inventory/inspections?page=2"');
    expect(detail).toContain("← Zurück<");
    expect(detail).toContain(`${base}/edit?returnTo=${RT}`);
    expect(detail).toContain(`${base}/delete?returnTo=${RT}`);
    const edit = await (await inventoryRoutes.request(`${base}/edit?returnTo=${RT}`)).text();
    expect(edit).toContain(`href="/inventory/item1/inspections/r1?returnTo=${RT}"`);
    expect(edit).toContain(`action="/inventory/item1/inspections/r1?returnTo=${RT}"`);
    const saved = await inventoryRoutes.request(`${base}?returnTo=${RT}`, {
      method: "POST",
      body: formBody({ note: "ok" }),
    });
    expect(saved.headers.get("location")).toBe(`/inventory/item1/inspections/r1?returnTo=${RT}`);
    const plain = await (await inventoryRoutes.request(base)).text();
    expect(plain).toContain("Zurück zur Liste");
  });

  it("hides edit+delete for legacy records and without delete permission", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspect", "inventory:inspection:delete"]),
      disabled: false,
    };
    recordFindFirstResult = rec({ result: null, recordedBy: null });
    const legacy = await (await inventoryRoutes.request(base)).text();
    expect(legacy).not.toContain(`${base}/edit`);
    expect(legacy).not.toContain(`${base}/delete`);
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspect"]),
      disabled: false,
    };
    recordFindFirstResult = rec();
    expect(await (await inventoryRoutes.request(base)).text()).not.toContain(`${base}/delete`);
  });

  it("404s for a record of another item or a legacy record on mutate", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspect", "inventory:inspection:delete"]),
      disabled: false,
    };
    recordFindFirstResult = rec({ inspection: { name: "x", inventoryItemId: "other" } });
    expect((await inventoryRoutes.request(base)).status).toBe(404);
    recordFindFirstResult = rec({ result: null, recordedBy: null });
    expect((await inventoryRoutes.request(`${base}/delete`, { method: "POST" })).status).toBe(404);
    expect(
      (await inventoryRoutes.request(base, { method: "POST", body: formBody({ note: "x" }) }))
        .status,
    ).toBe(404);
  });

  it("edit updates only inspector and note", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspect"]),
      disabled: false,
    };
    recordFindFirstResult = rec();
    const res = await inventoryRoutes.request(base, {
      method: "POST",
      body: formBody({
        inspectorPersonId: "person1",
        note: " ok ",
        result: "failed",
        inspectedAt: "2020-01-01",
      }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls.find((u) => u.table === inventoryInspectionRecords)!.set).toEqual({
      inspectorPersonId: "person1",
      note: "ok",
    });
  });

  it("delete recomputes inspectedAt (null when none left), dueDate untouched", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspection:delete"]),
      disabled: false,
    };
    recordFindFirstResult = rec();
    txLatestResult = [{ at: null }];
    expect((await inventoryRoutes.request(`${base}/delete`, { method: "POST" })).status).toBe(302);
    expect(deleteCalls.some((d) => d.table === inventoryInspectionRecords)).toBe(true);
    expect(updateCalls.find((u) => u.table === inventoryInspections)!.set).toEqual({
      inspectedAt: null,
    });
    txLatestResult = [{ at: "2026-03-01" }];
    updateCalls.length = 0;
    await inventoryRoutes.request(`${base}/delete`, { method: "POST" });
    expect(updateCalls.find((u) => u.table === inventoryInspections)!.set).toEqual({
      inspectedAt: "2026-03-01",
    });
  });

  it("delete recomputes the inspection type of the record, not the record itself", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["inventory:read", "inventory:inspection:delete"]),
      disabled: false,
    };
    recordFindFirstResult = rec();
    txLatestResult = [{ at: null }];
    await inventoryRoutes.request(`${base}/delete`, { method: "POST" });
    const { deleteInspectionRecord } = await import("../lib/inventory-store.js");
    expect(deleteInspectionRecord).toHaveBeenCalledWith("r1", "p1");
  });
});
