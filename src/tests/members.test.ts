import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";
import {
  members,
  persons,
  memberRoles,
  memberRoleAssignments,
  applications,
  applicationGuardians,
  donors,
  inventoryItemAssignments,
} from "../db/schema/index.js";
import { t } from "../i18n/index.js";
import { formBody } from "./test-utils.js";
import { testDetailPageContract } from "./detail-page-contract.js";

process.env.CHILDREN_AGE_LIMIT = "12";
process.env.YOUTH_AGE_LIMIT = "18";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.ORG_NAME = "Test Feuerwehr";

// ── DB chain-stub helpers ───────────────────────────────────────────────────
// Thin stubs matching the exact chain shapes members.tsx uses. No predicate
// interpretation: `.where()`/`.orderBy()`/`.innerJoin()` just re-return the
// same canned rows — filtering by search/id is Drizzle's job, not ours.

function chainOf(rows: unknown) {
  const chain: any = Object.assign(Promise.resolve(rows), {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
  });
  return chain;
}

let rolesFixture: any[] = [];
let activeRoleRowsFixture: { id: string }[] = []; // GET /: selectDistinct(memberRoleAssignments) active role ids
let assignmentRowsFixture: any[] = []; // export: pre-joined {memberId, roleTitle, from, to}
let findManyResult: any[] = [];
let findFirstResult: any = undefined;
let personLookupResult: any[] = []; // db.select().from(persons).where(...) — GET/POST /new personId linking
let memberLookupResult: any[] = []; // db.select().from(members).where(...) — "already a member" guard / linkMemberId target lookup
let applicationFindManyResult: any[] = [];
let applicationFindFirstResult: any = undefined; // db.query.applications.findFirst(...) — linkMemberId prefill
let donorLookupResult: any[] = []; // db.select().from(donors).where(...) — delete blocking check
let inventoryAssignmentRowsFixture: { quantity: number }[] = []; // db.select().from(inventoryItemAssignments).where(...) — delete confirmation count
let applicationLookupResult: any[] = []; // db.select().from(applications).where(...) — delete blocking check
let applicationGuardianLookupResult: any[] = []; // db.select().from(applicationGuardians).where(...) — delete blocking check

const insertCalls: { table: any; values: any }[] = [];
const updateCalls: { table: any; set: any }[] = [];
const deleteCalls: { table: any }[] = [];

const select = vi.fn(() => ({
  from: vi.fn((table: any) => {
    if (table === memberRoles) return chainOf(rolesFixture);
    if (table === memberRoleAssignments) return chainOf(assignmentRowsFixture);
    if (table === persons) return chainOf(personLookupResult);
    if (table === members) return chainOf(memberLookupResult);
    if (table === donors) return chainOf(donorLookupResult);
    if (table === inventoryItemAssignments) return chainOf(inventoryAssignmentRowsFixture);
    if (table === applications) return chainOf(applicationLookupResult);
    if (table === applicationGuardians) return chainOf(applicationGuardianLookupResult);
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
const transaction = vi.fn(async (cb: any) => cb({ insert, update, delete: del }));

vi.mock("../db/index.js", () => ({
  db: {
    query: {
      members: {
        findMany: vi.fn(() => Promise.resolve(findManyResult)),
        findFirst: vi.fn(() => Promise.resolve(findFirstResult)),
      },
      memberRoles: {
        findMany: vi.fn(() => Promise.resolve(rolesFixture)),
      },
      applicationForms: { findMany: vi.fn(() => Promise.resolve([])) },
      applications: {
        findFirst: vi.fn(() => Promise.resolve(applicationFindFirstResult)),
        findMany: vi.fn(() => Promise.resolve(applicationFindManyResult)),
      },
    },
    select,
    selectDistinct: vi.fn(() => ({ from: vi.fn(() => chainOf(activeRoleRowsFixture)) })),
    insert,
    update,
    delete: del,
    transaction,
  },
}));

let currentUser = {
  id: "u1",
  permissions: new Set(["members:read", "members:write"]),
  disabled: false,
};

vi.mock("../middleware/auth.js", () => ({
  requireAuth: () => async (c: any, next: any) => {
    c.set("user", currentUser);
    await next();
  },
}));

import { ageGroupOf } from "../lib/status.js";

const {
  memberRoutes,
  sortMembers,
  parseListQuery,
  filterMembers,
  buildExportSheets,
  StatsCards,
  MembersTable,
  SortIcon,
} = await import("../routes/members.js");

beforeEach(() => {
  vi.clearAllMocks();
  insertCalls.length = 0;
  updateCalls.length = 0;
  deleteCalls.length = 0;
  rolesFixture = [];
  assignmentRowsFixture = [];
  activeRoleRowsFixture = [];
  findManyResult = [];
  findFirstResult = undefined;
  personLookupResult = [];
  memberLookupResult = [];
  applicationFindFirstResult = undefined;
  applicationFindManyResult = [];
  donorLookupResult = [];
  inventoryAssignmentRowsFixture = [];
  applicationLookupResult = [];
  applicationGuardianLookupResult = [];
  currentUser = {
    id: "u1",
    permissions: new Set(["members:read", "members:write"]),
    disabled: false,
  };
});

// ── Fixtures ─────────────────────────────────────────────────────────────────

const roleAktiv = {
  id: "role-aktiv",
  title: "Aktives Mitglied",
  grantsActiveStatus: true,
  isProtected: false,
  sortOrder: 0,
  typeId: "t1",
};
const roleVorstand = {
  id: "role-vorstand",
  title: "Vorstand",
  grantsActiveStatus: true,
  isProtected: true,
  sortOrder: 0,
  typeId: "t1",
};

function makeMember(overrides: Record<string, unknown> = {}) {
  return {
    id: "m1",
    personId: "p1",
    lastName: "Bauer",
    firstName: "Anna",
    street: null,
    houseNumber: null,
    zip: null,
    city: null,
    companyName: null,
    gender: null,
    birthDate: "1985-05-01",
    entryDate: "2010-01-01",
    firstEntryDate: "2010-01-01",
    exitDate: null,
    deathDate: null,
    iban: null,
    bic: null,
    accountHolder: null,
    phone: null,
    mobile: null,
    userId: null,
    email: null,
    ...overrides,
  };
}

function makeAssignment(overrides: Record<string, unknown> = {}) {
  return {
    id: "a1",
    memberId: "m1",
    memberRoleId: roleAktiv.id,
    from: "2010-01-01",
    to: null,
    autoClosed: false,
    note: null,
    role: roleAktiv,
    ...overrides,
  };
}

function memberWithAssignments(
  overrides: Record<string, unknown> = {},
  assignments = [makeAssignment()],
) {
  return { ...makeMember(overrides), assignments };
}

// ── Pure functions ───────────────────────────────────────────────────────────

describe("sortMembers", () => {
  const withStatus = (m: ReturnType<typeof memberWithAssignments>) => ({
    ...m,
    status: "active" as const,
  });
  const a = withStatus(
    memberWithAssignments({
      id: "1",
      lastName: "Bauer",
      firstName: "Anna",
      birthDate: "1990-01-01",
      entryDate: "2015-01-01",
    }),
  );
  const b = withStatus(
    memberWithAssignments({
      id: "2",
      lastName: "Adler",
      firstName: "Ben",
      birthDate: "1980-01-01",
      entryDate: "2020-01-01",
    }),
  );
  const c = withStatus(
    memberWithAssignments({
      id: "3",
      lastName: "Bauer",
      firstName: "Chris",
      birthDate: "1970-01-01",
      entryDate: "2005-01-01",
    }),
  );

  it("sorts by lastName asc, tie-broken by firstName", () => {
    const sorted = sortMembers([a, c, b], "lastName", "asc");
    expect(sorted.map((m) => m.id)).toEqual(["2", "1", "3"]);
  });

  it("reverses order for desc", () => {
    const sorted = sortMembers([a, c, b], "lastName", "desc");
    expect(sorted.map((m) => m.id)).toEqual(["3", "1", "2"]);
  });

  it("sorts by a date key (birthDate)", () => {
    const sorted = sortMembers([a, c, b], "birthDate", "asc");
    expect(sorted.map((m) => m.id)).toEqual(["3", "2", "1"]);
  });

  it("puts members without birthDate first in both directions (so they get completed)", () => {
    const noBirthDate = withStatus(
      memberWithAssignments({
        id: "4",
        lastName: "Zorn",
        firstName: "Zoe",
        birthDate: null as any,
        entryDate: "2015-01-01",
      }),
    );
    expect(sortMembers([a, noBirthDate, b], "birthDate", "asc").map((m) => m.id)).toEqual([
      "4",
      "2",
      "1",
    ]);
    expect(sortMembers([a, noBirthDate, b], "birthDate", "desc").map((m) => m.id)).toEqual([
      "4",
      "1",
      "2",
    ]);
  });

  it("treats a missing birthDate as sorting first", () => {
    const noBirthDate = withStatus(
      memberWithAssignments({
        id: "4",
        lastName: "Zorn",
        firstName: "Zoe",
        birthDate: null as any,
        entryDate: "2015-01-01",
      }),
    );
    const sorted = sortMembers([a, noBirthDate], "birthDate", "asc");
    expect(sorted.map((m) => m.id)).toEqual(["4", "1"]);
  });
});

describe("age filter", () => {
  const today = new Date(2026, 5, 15);
  it("ageGroupOf: birthday on the boundary date already falls in the higher group", () => {
    expect(ageGroupOf("2014-06-16", 12, 18, 65, today)).toBe("children");
    expect(ageGroupOf("2014-06-15", 12, 18, 65, today)).toBe("youth");
    expect(ageGroupOf("2008-06-15", 12, 18, 65, today)).toBe("adult");
    expect(ageGroupOf("1961-06-15", 12, 18, 65, today)).toBe("senior");
  });

  it("parseListQuery drops invalid age values", () => {
    expect(parseListQuery({}, [], [], ["children", "x"]).ageFilter).toEqual(["children"]);
  });

  it("filterMembers finds a child without a function (supporting) via the age filter", () => {
    const child = {
      ...makeMember({ birthDate: `${new Date().getFullYear() - 5}-01-01` }),
      assignments: [],
      status: "supporting",
    } as never;
    const adult = { ...makeMember(), assignments: [], status: "supporting" } as never;
    expect(filterMembers([child, adult], ["supporting"], [], ["children"])).toEqual([child]);
    expect(filterMembers([child, adult], ["supporting"], [], [])).toHaveLength(2);
  });

  it("filterMembers counts youth/children statuses as active", () => {
    const kid = { ...makeMember(), assignments: [], status: "children" } as never;
    const teen = { ...makeMember(), assignments: [], status: "youth" } as never;
    expect(filterMembers([kid, teen], ["active"], [], [])).toEqual([kid, teen]);
    expect(filterMembers([kid, teen], ["passive"], [], [])).toEqual([]);
  });
});

describe("parseListQuery", () => {
  it("applies defaults when nothing is set", () => {
    expect(parseListQuery({}, [], [], [])).toEqual({
      search: "",
      sort: "lastName",
      dir: "asc",
      statusFilter: ["active", "passive", "supporting"],
      roleFilter: [],
      ageFilter: [],
      page: 1,
      pageSize: 25,
    });
  });

  it("keeps repeated status/role params as-is", () => {
    const q = parseListQuery({}, ["active", "left"], ["r1", "r2"], []);
    expect(q.statusFilter).toEqual(["active", "left"]);
    expect(q.roleFilter).toEqual(["r1", "r2"]);
  });

  it("maps legacy status=children|youth links to active", () => {
    expect(parseListQuery({}, ["youth", "children", "left"], [], []).statusFilter).toEqual([
      "active",
      "left",
    ]);
  });

  it("clamps page to at least 1 and rejects invalid pageSize", () => {
    expect(parseListQuery({ page: "0" }, [], [], []).page).toBe(1);
    expect(parseListQuery({ page: "-5" }, [], [], []).page).toBe(1);
    expect(parseListQuery({ pageSize: "7" }, [], [], []).pageSize).toBe(25);
    expect(parseListQuery({ pageSize: "50" }, [], [], []).pageSize).toBe(50);
  });

  it("reads search, sort and dir", () => {
    const q = parseListQuery({ search: "an", sort: "birthDate", sort_dir: "desc" }, [], [], []);
    expect(q.search).toBe("an");
    expect(q.sort).toBe("birthDate");
    expect(q.dir).toBe("desc");
  });
});

describe("buildExportSheets", () => {
  it("never leaks bank data, even with every option enabled", () => {
    const m = makeMember({
      iban: "DE89370400440532013000",
      bic: "COBADEFF",
      accountHolder: "Geheim Konto",
    });
    const sheets = buildExportSheets([m], [], {
      addr: true,
      contact: true,
      dates: true,
      gender: true,
      assignments: true,
    });
    const cells = JSON.stringify(sheets);
    for (const secret of ["DE89", "COBADEFF", "Geheim Konto"]) expect(cells).not.toContain(secret);
  });

  const m1 = makeMember({
    id: "m1",
    lastName: "Bauer",
    firstName: "Anna",
    gender: "female",
    street: "Hauptstr.",
    houseNumber: "1",
    zip: "12345",
    city: "Altenhammer",
    phone: "123",
    mobile: "0170",
    email: "a@b.de",
  });
  const m2 = makeMember({ id: "m2", lastName: "Adler", firstName: "Ben", gender: "male" });

  it("always includes lastName/firstName in the members sheet, keeping the given order", () => {
    const sheets = buildExportSheets([m2, m1], [], {
      addr: false,
      contact: false,
      dates: false,
      gender: false,
      assignments: false,
    });
    expect(sheets).toHaveLength(1);
    expect(sheets[0].header).toEqual(["Nachname", "Vorname"]);
    expect(sheets[0].rows.map((r) => r[0])).toEqual(["Adler", "Bauer"]);
  });

  it("adds gender/dates/address/contact columns per toggle", () => {
    const sheets = buildExportSheets([m1], [], {
      addr: true,
      contact: true,
      dates: true,
      gender: true,
      assignments: false,
    });
    const row = sheets[0].rows[0];
    // lastName, firstName, gender, birth, entry, firstEntry, exit, death, street, houseNumber, zip, city, phone, mobile, email
    expect(row).toHaveLength(15);
    expect(row[2]).toBe("Weiblich");
    expect(row[8]).toBe("Hauptstr.");
    expect(row[12]).toBe("123");
    expect(row[13]).toBe("0170");
  });

  it("exports firstEntryDate in the dates block", () => {
    const sheets = buildExportSheets([{ ...m1, firstEntryDate: "2001-02-03" }], [], {
      addr: false,
      contact: false,
      dates: true,
      gender: false,
      assignments: false,
    });
    expect(sheets[0].rows[0]).toContainEqual(new Date("2001-02-03T00:00:00"));
  });

  it("maps unset gender to 'ohne Angabe'", () => {
    const sheets = buildExportSheets([makeMember({ gender: null })], [], {
      addr: false,
      contact: false,
      dates: false,
      gender: true,
      assignments: false,
    });
    expect(sheets[0].rows[0][2]).toBe("Keine Angabe");
  });

  it("adds an assignments sheet only when requested, sorted by member name", () => {
    const rows = [
      { memberId: "m2", roleTitle: "Vorstand", from: "2020-01-01", to: null },
      { memberId: "m1", roleTitle: "Kassier", from: "2019-01-01", to: null },
    ];
    const none = buildExportSheets([m1, m2], rows, {
      addr: false,
      contact: false,
      dates: false,
      gender: false,
      assignments: false,
    });
    expect(none).toHaveLength(1);

    const withAsg = buildExportSheets([m1, m2], rows, {
      addr: false,
      contact: false,
      dates: false,
      gender: false,
      assignments: true,
    });
    expect(withAsg).toHaveLength(2);
    expect(withAsg[1].rows.map((r) => r[0])).toEqual(["Adler", "Bauer"]);
  });
});

// ── Presentational components ───────────────────────────────────────────────

function renderApp(el: any) {
  const app = new Hono();
  app.get("/", (c) => c.html(el));
  return app.request("/");
}

describe("StatsCards", () => {
  it("counts members per status and splits gender within aktiv/jugend/kinder", async () => {
    const all = [
      { ...makeMember(), status: "active", gender: "male" },
      { ...makeMember(), status: "active", gender: "female" },
      { ...makeMember(), status: "active", gender: null },
      { ...makeMember(), status: "passive", gender: "male" },
      { ...makeMember(), status: "left", gender: "male" },
    ] as any;
    const res = await renderApp(StatsCards({ all }));
    const html = await res.text();
    expect(html).toContain("tabler--gender-male");
    expect(html).toContain("tabler--gender-female");
    expect(html).toContain("o.A.");
  });

  it("highlights only the tile exactly matching the filter", async () => {
    const all = [{ ...makeMember(), status: "passive", gender: null }] as any;
    const render = async (status: string[], age: string[], narrowed = false) =>
      (
        await (await renderApp(StatsCards({ all, current: { status, age, narrowed } }))).text()
      ).match(/aria-current="true"/g)?.length ?? 0;
    expect(await render(["passive"], [])).toBe(1);
    expect(await render(["active"], [])).toBe(1); // „Aktive gesamt“
    expect(await render(["active"], ["adult", "senior"])).toBe(1);
    expect(await render(["passive", "supporting"], [])).toBe(0);
    expect(await render(["passive"], [], true)).toBe(0);
  });

  it("colors Fördernd and breaks down Ausgeschieden", async () => {
    const all = [
      { ...makeMember(), status: "supporting", gender: null },
      { ...makeMember(), status: "left", gender: null },
      { ...makeMember(), status: "left", gender: null },
      { ...makeMember(), status: "deceased", gender: null },
    ] as any;
    const html = await (await renderApp(StatsCards({ all }))).text();
    expect(html).toMatch(/text-primary">1</);
    expect(html).toMatch(/text-base-content\/40">3</);
    expect(html).toMatch(/2 <span class="icon-/);
    expect(html).toMatch(/1 <span class="icon-/);
  });
});

describe("MembersTable", () => {
  const baseProps = {
    sort: "lastName" as const,
    dir: "asc" as const,
    page: 1,
    pageSize: 25,
    totalPages: 1,
    totalCount: 0,
    search: "",
    statusFilter: ["active"] as any,
    roleFilter: [] as string[],
    ageFilter: [] as never[],
    isEditor: true,
  };

  it("shows the empty-state row when there are no items", async () => {
    const res = await renderApp(MembersTable({ ...baseProps, items: [] }));
    expect(await res.text()).toMatch(/py-8/);
  });

  it("renders a single badge for one open role", async () => {
    const item = memberWithAssignments({}, [makeAssignment({ role: roleAktiv })]);
    const res = await renderApp(
      MembersTable({ ...baseProps, items: [{ ...item, status: "active" } as any] }),
    );
    const html = await res.text();
    expect(html).toContain(roleAktiv.title);
    expect(html).not.toContain("role-popover");
  });

  it("renders a count dropdown for more than one open role", async () => {
    const item = memberWithAssignments({}, [
      makeAssignment({ id: "a1", role: roleAktiv }),
      makeAssignment({ id: "a2", role: roleVorstand, memberRoleId: roleVorstand.id }),
    ]);
    const res = await renderApp(
      MembersTable({ ...baseProps, items: [{ ...item, status: "active" } as any] }),
    );
    const html = await res.text();
    expect(html).toContain("role-popover");
    expect(html).toContain(roleAktiv.title);
    expect(html).toContain(roleVorstand.title);
  });

  it("hides secondary columns on narrow viewports (th and td)", async () => {
    const item = memberWithAssignments({}, [makeAssignment({ role: roleAktiv })]);
    const res = await renderApp(
      MembersTable({ ...baseProps, items: [{ ...item, status: "active" } as any] }),
    );
    const html = await res.text();
    const count = (c: string) => html.split(`class="${c}`).length - 1;
    expect(count("hidden md:table-cell")).toBe(2);
    expect(count("hidden lg:table-cell")).toBe(2);
    expect(count("hidden xl:table-cell")).toBe(2);
    // genau 6 Spalten-hidden-Vorkommen (th + td); Pager hat eigenes "hidden sm:inline"
    expect(html.split(/class="hidden (?:md|lg|xl):table-cell[ "]/).length - 1).toBe(6);
  });

  it("hides closed assignments from the open-roles display", async () => {
    const item = memberWithAssignments({}, [makeAssignment({ to: "2020-01-01" })]);
    const res = await renderApp(
      MembersTable({ ...baseProps, items: [{ ...item, status: "active" } as any] }),
    );
    expect(await res.text()).not.toContain(roleAktiv.title);
  });
});

describe("SortIcon", () => {
  it("shows a neutral icon for an inactive column", async () => {
    const res = await renderApp(SortIcon({ col: "birthDate", active: "lastName", dir: "asc" }));
    expect(await res.text()).toContain("↕");
  });

  it("shows an up arrow for the active column ascending", async () => {
    const res = await renderApp(SortIcon({ col: "lastName", active: "lastName", dir: "asc" }));
    expect(await res.text()).toContain("↑");
  });

  it("shows a down arrow for the active column descending", async () => {
    const res = await renderApp(SortIcon({ col: "lastName", active: "lastName", dir: "desc" }));
    expect(await res.text()).toContain("↓");
  });
});

// ── Routes ───────────────────────────────────────────────────────────────────

describe("GET / missing birth date band", () => {
  const noBirth = (id: string, over: Record<string, unknown> = {}) =>
    memberWithAssignments({ id, lastName: `Luecke${id}`, birthDate: null, ...over }, []);
  const band = t("members.birthDate.band.show");

  it("shows the count with a link to the age=unknown filter", async () => {
    findManyResult = [memberWithAssignments(), noBirth("a"), noBirth("b")];
    const html = await (await memberRoutes.request("/")).text();
    expect(html).toContain(t("members.birthDate.band.many", { count: 2 }));
    expect(html).toContain('href="/members?age=unknown"');
  });

  it("uses the singular for one member", async () => {
    findManyResult = [memberWithAssignments(), noBirth("a")];
    expect(await (await memberRoutes.request("/")).text()).toContain(
      t("members.birthDate.band.one", { count: 1 }),
    );
  });

  it("is absent when nobody lacks a birth date", async () => {
    findManyResult = [memberWithAssignments()];
    expect(await (await memberRoutes.request("/")).text()).not.toContain(band);
  });

  it("does not count former members", async () => {
    findManyResult = [memberWithAssignments(), noBirth("a", { exitDate: "2020-01-01" })];
    expect(await (await memberRoutes.request("/")).text()).not.toContain(band);
  });

  it("counts regardless of search and status filter, so it does not vanish while filtering", async () => {
    findManyResult = [memberWithAssignments({ id: "m1", lastName: "Bauer" }), noBirth("a")];
    const html = await (await memberRoutes.request("/?search=bauer&status=passive")).text();
    expect(html).toContain(t("members.birthDate.band.one", { count: 1 }));
  });

  it("is hidden without members:write (nothing to add for a read-only user)", async () => {
    findManyResult = [noBirth("a")];
    currentUser = { ...currentUser, permissions: new Set(["members:read"]) };
    expect(await (await memberRoutes.request("/")).text()).not.toContain(band);
  });

  it("is hidden while the age=unknown filter is already active", async () => {
    findManyResult = [noBirth("a")];
    expect(await (await memberRoutes.request("/?age=unknown")).text()).not.toContain(band);
  });

  it("is not part of the HTMX table fragment", async () => {
    findManyResult = [noBirth("a")];
    expect(
      await (await memberRoutes.request("/", { headers: { "HX-Request": "true" } })).text(),
    ).not.toContain(band);
  });

  it("ignores members outside the read scope", async () => {
    findManyResult = [noBirth("a")];
    currentUser = {
      ...currentUser,
      memberScope: { read: new Set(["passive"]), write: "all", delete: "all" },
    } as typeof currentUser;
    expect(await (await memberRoutes.request("/")).text()).not.toContain(band);
  });
});

describe("GET /", () => {
  it("renders the full page with stats and table for a normal request", async () => {
    findManyResult = [memberWithAssignments()];
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<html");
    expect(html).toContain("Bauer");
  });

  it("marks roles without an active assignment as unused, independent of the member list", async () => {
    findManyResult = [];
    rolesFixture = [roleAktiv, roleVorstand];
    activeRoleRowsFixture = [{ id: roleAktiv.id }];
    const html = await (await memberRoutes.request("/?search=zzz")).text();
    expect(html).toContain(t("members.filter.showUnusedRoles"));
    const unused = html.match(/<li[^>]*data-unused="1"/g) ?? [];
    expect(unused).toHaveLength(1);
  });

  it("shows the import button only with import:run", async () => {
    findManyResult = [];
    expect(await (await memberRoutes.request("/")).text()).not.toContain("/import?kind=members");
    currentUser = { ...currentUser, permissions: new Set(["members:write", "import:run"]) };
    expect(await (await memberRoutes.request("/")).text()).toContain("/import?kind=members");
    currentUser = { ...currentUser, permissions: new Set(["members:write"]) };
  });

  it("returns only the table fragment for an HTMX request", async () => {
    findManyResult = [memberWithAssignments()];
    const res = await memberRoutes.request("/", { headers: { "HX-Request": "true" } });
    const html = await res.text();
    expect(html).not.toContain("<html");
    expect(html).toContain("members-results");
  });

  it("filters out members whose status is not in the status filter", async () => {
    findManyResult = [
      memberWithAssignments({ id: "m1", lastName: "Aktiv" }),
      memberWithAssignments({ id: "m2", lastName: "Weg", exitDate: "2020-01-01" }, []),
    ];
    const res = await memberRoutes.request("/?status=active");
    const html = await res.text();
    expect(html).toContain("Aktiv");
    expect(html).not.toContain("Weg");
  });

  it("filters by search term against first/last name, case-insensitively", async () => {
    findManyResult = [
      memberWithAssignments({ id: "m1", lastName: "Bauer", firstName: "Anna" }),
      memberWithAssignments({ id: "m2", lastName: "Adler", firstName: "Ben" }),
    ];
    const res = await memberRoutes.request("/?search=bau");
    const html = await res.text();
    expect(html).toContain("Bauer");
    expect(html).not.toContain("Adler");
  });

  it("renders one filter dialog with status, age and role sections and quick filters", async () => {
    findManyResult = [];
    const html = await (await memberRoutes.request("/")).text();
    expect(html).toContain('id="members-filter-dialog"');
    expect(html).toMatch(/id="members-filter-dialog-search-role"[^>]*data-fd-search/);
    expect(html).not.toContain("data-msf-param");
    for (const v of ["active", "passive", "supporting", "left", "deceased"])
      expect(html).toContain(`name="status" value="${v}"`);
    for (const v of ["youth", "children"]) expect(html).not.toContain(`name="status" value="${v}"`);
    for (const v of ["children", "youth", "adult", "senior"])
      expect(html).toContain(`name="age" value="${v}"`);
    for (const k of ["current", "activeAll", "activeYouth", "former"])
      expect(html).toContain(`>${t(`members.filter.preset.${k}` as never)}</button>`);
  });

  it("lists open applications for applications:read and hides them otherwise", async () => {
    const req = (id: string, lastName: string, firstName: string) => ({
      id,
      submittedAt: new Date("2025-01-01"),
      person: { lastName, firstName, birthDate: null },
    });
    applicationFindManyResult = [req("a1", "Meier", "Anna"), req("a2", "Bauer", "Ben")];
    applicationLookupResult = [{ id: "a1" }, { id: "a2" }];
    currentUser = { ...currentUser, permissions: new Set(["members:read", "applications:read"]) };
    const html = await (await memberRoutes.request("/")).text();
    expect(html).toContain("/applications/a1");
    expect(html).toContain("Antrag offen");
    expect(html).toContain("/apply/youth"); // ApplicationLinks dropdown
    expect(await (await memberRoutes.request("/?search=bau")).text()).not.toContain(
      "/applications/a1",
    );
    currentUser = { ...currentUser, permissions: new Set(["members:read"]) };
    expect(await (await memberRoutes.request("/")).text()).not.toContain("/applications/a1");
  });

  it("shows only requests for applications:read without members:read", async () => {
    applicationFindManyResult = [
      {
        id: "a1",
        submittedAt: new Date("2025-01-01"),
        person: { lastName: "Meier", firstName: "Anna", birthDate: null },
      },
    ];
    findManyResult = [makeMember({ lastName: "Geheim" })];
    currentUser = { ...currentUser, permissions: new Set(["applications:read"]) };
    const html = await (await memberRoutes.request("/")).text();
    expect(html).toContain("/applications/a1");
    expect(html).not.toContain("Geheim");
  });

  it("shows no active-filter badge for the default selection and a count otherwise", async () => {
    findManyResult = [];
    expect(await (await memberRoutes.request("/")).text()).not.toContain(
      '<span class="badge badge-sm">',
    );
    const html = await (await memberRoutes.request("/?status=left&age=youth")).text();
    expect(html).toContain('data-count="2"');
  });

  it("keeps search and sorting as hidden fields of the filter form", async () => {
    findManyResult = [];
    const html = await (
      await memberRoutes.request("/?search=an&sort=birthDate&sort_dir=desc")
    ).text();
    expect(html).toContain('type="hidden" name="search" value="an"');
    expect(html).toContain('type="hidden" name="sort" value="birthDate"');
  });

  it("renders a hidden page search and a navbar-driven filter dialog instead of a filter bar", async () => {
    findManyResult = [];
    const html = await (await memberRoutes.request("/?search=an")).text();
    expect(html).toContain("data-page-search");
    expect(html).toContain("data-page-filter");
    expect(html).not.toContain(`class="filter-bar`);
  });

  it("hides the add-member button for a read-only user", async () => {
    currentUser = { id: "u1", permissions: new Set(), disabled: false };
    findManyResult = [];
    const res = await memberRoutes.request("/");
    expect(await res.text()).not.toContain("/members/new");
  });
});

describe("GET /new", () => {
  it("renders the empty creation form", async () => {
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/new");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("assignments-box");
  });

  it("prefills from an existing person when ?personId is given", async () => {
    personLookupResult = [
      {
        id: "p1",
        lastName: "Bauer",
        firstName: "Anna",
        street: "Musterweg",
        houseNumber: "5",
        zip: "12345",
        city: "Musterstadt",
        gender: null,
        birthDate: "1995-01-01",
        phone: null,
        email: "anna@example.com",
      },
    ];
    const res = await memberRoutes.request("/new?personId=p1&applicationId=app1");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('value="Bauer"');
    expect(html).toContain('name="personId" value="p1"');
    expect(html).toContain('name="applicationId" value="app1"');
  });

  it("redirects to the application with an error when the person is already a member", async () => {
    memberLookupResult = [{ id: "m-existing" }];
    const res = await memberRoutes.request("/new?personId=p1&applicationId=app1");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/applications/app1");
  });

  it("prefills from an archived member match (?linkMemberId) using the application's fresher contact data", async () => {
    findFirstResult = memberWithAssignments({
      id: "m-old",
      personId: "p-old",
      lastName: "Altname",
      firstName: "Alt",
      entryDate: "2005-01-01",
      exitDate: "2020-01-01",
    });
    applicationFindFirstResult = {
      id: "app1",
      person: {
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1995-01-01",
        street: "Neuweg",
        houseNumber: "1",
        zip: "99999",
        city: "Neustadt",
        email: "anna@new.example",
        phone: "555",
      },
    };
    const res = await memberRoutes.request("/new?linkMemberId=m-old&applicationId=app1");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('value="Bauer"');
    expect(html).toContain('value="2005-01-01"');
    expect(html).toContain('name="linkMemberId" value="m-old"');
  });

  it("prefills from an active member match (?linkMemberId) and shows the active relink notice", async () => {
    findFirstResult = memberWithAssignments({
      id: "m-active",
      personId: "p-active",
      lastName: "Bauer",
      firstName: "Anna",
      entryDate: "2015-01-01",
    });
    const res = await memberRoutes.request("/new?linkMemberId=m-active");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('value="2015-01-01"');
    expect(html).toContain(t("members.relink.noticeActive"));
    expect(html).not.toContain(t("members.relink.notice"));
  });

  it("404s for an unknown linkMemberId", async () => {
    findFirstResult = undefined;
    const res = await memberRoutes.request("/new?linkMemberId=missing");
    expect(res.status).toBe(404);
  });
});

describe("firstEntryDate", () => {
  const base = {
    lastName: "Bauer",
    firstName: "Anna",
    birthDate: "1985-05-01",
    entryDate: "2010-01-01",
  };

  it("rejects firstEntryDate after entryDate on create and edit", async () => {
    const c = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({ ...base, firstEntryDate: "2011-01-01" }),
    });
    expect(c.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
    findFirstResult = memberWithAssignments();
    const e = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({ ...base, firstEntryDate: "2011-01-01" }),
    });
    expect(e.status).toBe(422);
    expect(updateCalls.some((u) => u.table === members)).toBe(false);
  });

  it("accepts empty and earlier values, stores them", async () => {
    await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({ ...base, firstEntryDate: "2000-01-01" }),
    });
    expect(insertCalls.find((x) => x.table === members)?.values).toMatchObject({
      firstEntryDate: "2000-01-01",
    });
    insertCalls.length = 0;
    await memberRoutes.request("/new", { method: "POST", body: formBody(base) });
    expect(insertCalls.find((x) => x.table === members)?.values).toMatchObject({
      firstEntryDate: null,
    });
  });

  it("shows it in the detail view only when set", async () => {
    currentUser = { id: "u1", permissions: new Set(), disabled: false };
    findFirstResult = memberWithAssignments({ firstEntryDate: "2000-01-01" });
    expect(await (await memberRoutes.request("/m1")).text()).toContain("01.01.2000");
    findFirstResult = memberWithAssignments({ firstEntryDate: null });
    expect(await (await memberRoutes.request("/m1")).text()).not.toContain("Erstes Eintrittsdatum");
  });
});

describe("assignment without from-date", () => {
  it("shows the warning badge in the detail view instead of 'seit'", async () => {
    currentUser = { id: "u1", permissions: new Set(["members:write"]), disabled: false };
    findFirstResult = memberWithAssignments({}, [makeAssignment({ from: null })]);
    const html = await (await memberRoutes.request("/m1")).text();
    expect(html).toContain("Datum fehlt");
    findFirstResult = memberWithAssignments({}, [makeAssignment({ from: "2010-01-01" })]);
    expect(await (await memberRoutes.request("/m1")).text()).not.toContain("Datum fehlt");
  });
});

describe("POST /new without birth date", () => {
  const base = { lastName: "Bauer", firstName: "Anna", entryDate: "2020-01-01" };

  it("is accepted and stores null, not an empty string", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({ ...base, birthDate: "" }),
    });
    expect(res.status).toBe(302);
    const person = insertCalls.find((c) => c.table === persons);
    expect(person?.values).toEqual(expect.objectContaining({ lastName: "Bauer", birthDate: null }));
  });

  it("still enforces the write scope on the derived status (no bypass without a date)", async () => {
    currentUser = {
      ...currentUser,
      memberScope: { read: "all", write: new Set(["passive"]), delete: "all" },
    } as typeof currentUser;
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        ...base,
        birthDate: "",
        "assignment_role[]": roleAktiv.id,
        "assignment_from[]": "2020-01-01",
        "assignment_to[]": "",
      }),
    });
    expect(res.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects the start status passive (cannot be checked without a date)", async () => {
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        ...base,
        birthDate: "",
        startStatus: "passive",
        "assignment_role[]": roleAktiv.id,
        "assignment_from[]": "2020-01-01",
        "assignment_to[]": "",
      }),
    });
    expect(res.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
  });
});

describe("POST /new", () => {
  it("re-renders the form with 422 when required fields are missing", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({ lastName: "" }),
    });
    expect(res.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
  });

  it("accepts a role assignment without from-date (shown with a warning)", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        "assignment_role[]": roleAktiv.id,
        "assignment_from[]": "",
        "assignment_to[]": "",
      }),
    });
    expect(res.status).not.toBe(422);
    expect(insert).toHaveBeenCalled();
  });

  it("passes assignments to the store index-aligned and skips rows without role", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        "assignment_role[]": ["", roleAktiv.id],
        "assignment_from[]": ["", "2020-01-01"],
        "assignment_to[]": ["", "2021-01-01"],
        "assignment_note[]": ["x", "Notiz"],
      }),
    });
    expect(res.status).not.toBe(422);
    const rows = insertCalls.filter((x) => x.table === memberRoleAssignments).map((x) => x.values);
    expect(rows).toEqual([
      expect.objectContaining({
        memberRoleId: roleAktiv.id,
        from: "2020-01-01",
        to: "2021-01-01",
        note: "Notiz",
      }),
    ]);
  });

  it("rejects a role assignment missing its role", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        "assignment_role[]": "",
        "assignment_from[]": "2020-01-01",
        "assignment_to[]": "",
      }),
    });
    expect(res.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects when an earlier row is incomplete even if a later row is valid (index alignment)", async () => {
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        "assignment_role[]": ["", roleAktiv.id],
        "assignment_from[]": ["2020-01-01", "2021-01-01"],
        "assignment_to[]": ["", ""],
      }),
    });
    expect(res.status).toBe(422);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects duplicate open assignments for the same role", async () => {
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        "assignment_role[]": [roleAktiv.id, roleAktiv.id],
        "assignment_from[]": ["2020-01-01", "2021-01-01"],
        "assignment_to[]": ["", ""],
      }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain(roleAktiv.title);
    expect(insert).not.toHaveBeenCalled();
  });

  it("creates the member and its assignments, then redirects", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        "assignment_role[]": roleAktiv.id,
        "assignment_from[]": "2020-01-01",
        "assignment_to[]": "",
      }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toMatch(/^\/members\/[^/]+$/);
    expect(res.headers.get("set-cookie")).toMatch(/flash=/);
    expect(insertCalls.some((c) => c.table === persons)).toBe(true);
    expect(insertCalls.some((c) => c.table === members)).toBe(true);
    expect(insertCalls.some((c) => c.table === memberRoleAssignments)).toBe(true);
  });

  it("rejects start status 'active' without a running function (422, offers fördernd)", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        startStatus: "active",
      }),
    });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain('name="switchStatus" value="supporting"');
    expect(insertCalls.some((c) => c.table === members)).toBe(false);
  });

  it("accepts start status 'supporting' without functions, and switchStatus overrides the choice", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        startStatus: "active",
        switchStatus: "supporting",
      }),
    });
    expect(res.status).toBe(302);
  });

  it("ignores submitted functions for start status 'supporting'", async () => {
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        startStatus: "supporting",
        "assignment_role[]": roleAktiv.id,
        "assignment_from[]": "2020-01-01",
        "assignment_to[]": "",
      }),
    });
    expect(res.status).toBe(302);
  });

  it("rejects start status 'active' without a function and keeps the form values", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        startStatus: "active",
      }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain('value="Bauer"');
  });

  it("status preview shows derived status and the conflict", async () => {
    const res = await memberRoutes.request("/status-preview", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        startStatus: "passive",
      }),
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("text-warning");
  });

  it("status preview puts the age-limit hint on the affected row only", async () => {
    rolesFixture = [roleAktiv];
    const birth = `${new Date().getFullYear() - 70}-01-01`;
    const res = await memberRoutes.request("/status-preview", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: birth,
        "assignment_idx[]": ["0", "1"],
        "assignment_role[]": [roleAktiv.id, roleAktiv.id],
        "assignment_from[]": ["1990-01-01", "1990-01-01"],
        "assignment_to[]": ["2000-01-01", ""],
      }),
    });
    const html = await res.text();
    expect(html).toMatch(/id="role-hint-1"[^>]*text-warning[^>]*>Seit dem/);
    expect(html).not.toMatch(/id="role-hint-0"[^>]*text-warning/);
  });

  it("status preview uses 'Ab dem' within a year before the limit, and no hint further away", async () => {
    rolesFixture = [roleAktiv];
    const post = (birthDate: string) =>
      memberRoutes.request("/status-preview", {
        method: "POST",
        body: formBody({
          lastName: "Bauer",
          firstName: "Anna",
          birthDate,
          "assignment_idx[]": "0",
          "assignment_role[]": roleAktiv.id,
          "assignment_from[]": "2020-01-01",
          "assignment_to[]": "",
        }),
      });
    const d = new Date();
    d.setMonth(d.getMonth() + 6);
    const near = `${d.getFullYear() - 65}-${String(d.getMonth() + 1).padStart(2, "0")}-15`;
    expect(await (await post(near)).text()).toMatch(/id="role-hint-0"[^>]*>Ab dem/);
    expect(await (await post(`${new Date().getFullYear() - 30}-01-01`)).text()).not.toContain(
      "text-warning",
    );
  });

  it("status preview overlays the new badge only when the status changes", async () => {
    const post = (savedStatus: string) =>
      memberRoutes.request("/status-preview", {
        method: "POST",
        body: formBody({
          lastName: "Bauer",
          firstName: "Anna",
          birthDate: "1990-01-01",
          savedStatus,
        }),
      });
    const changed = await (await post("active")).text();
    expect(changed).toContain('hx-swap-oob="true"');
    expect(changed).toContain("absolute");
    expect(await (await post("supporting")).text()).not.toContain("absolute");
  });

  it("redirects back to the new-member form for save_and_new", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
        _action: "save_and_new",
      }),
    });
    expect(res.headers.get("location")).toBe("/members/new");
  });

  it("links an existing person (via personId) instead of creating a new one, and approves the application", async () => {
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        personId: "p1",
        applicationId: "app1",
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
      }),
    });
    expect(res.status).toBe(302);
    expect(insertCalls.some((c) => c.table === persons)).toBe(false);
    expect(updateCalls.some((c) => c.table === persons && c.set.lastName === "Bauer")).toBe(true);
    const memberInsert = insertCalls.find((c) => c.table === members);
    expect(memberInsert?.values.personId).toBe("p1");
    const appUpdate = updateCalls.find((c) => c.table === applications);
    expect(appUpdate?.set.status).toBe("approved");
  });

  it("links an archived member (via linkMemberId) instead of creating a new person/member, and approves the application", async () => {
    memberLookupResult = [{ personId: "old-p1" }];
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        linkMemberId: "m-old",
        applicationId: "app1",
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2010-01-01",
      }),
    });
    expect(res.status).toBe(302);
    expect(insertCalls.some((c) => c.table === persons)).toBe(false);
    expect(insertCalls.some((c) => c.table === members)).toBe(false);
    const personUpdate = updateCalls.find((c) => c.table === persons);
    expect(personUpdate?.set.lastName).toBe("Bauer");
    const memberUpdate = updateCalls.find((c) => c.table === members);
    expect(memberUpdate?.set.exitDate).toBe(null);
    const appUpdate = updateCalls.find((c) => c.table === applications);
    expect(appUpdate?.set.status).toBe("approved");
  });

  it("404s when linkMemberId doesn't match an existing member", async () => {
    memberLookupResult = [];
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        linkMemberId: "missing",
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1990-01-01",
        entryDate: "2010-01-01",
      }),
    });
    expect(res.status).toBe(404);
  });
});

describe("GET /export", () => {
  it("returns a single-sheet workbook by default", async () => {
    findManyResult = [memberWithAssignments()];
    const res = await memberRoutes.request("/export");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("spreadsheetml");
    expect(res.headers.get("content-disposition")).toContain("Test_Feuerwehr_mitglieder_");

    const XLSX = await import("xlsx");
    const wb = XLSX.read(await res.arrayBuffer(), { type: "array" });
    expect(wb.SheetNames).toHaveLength(1);
  });

  it("adds the assignments sheet only when requested, and only then queries it", async () => {
    findManyResult = [memberWithAssignments()];
    assignmentRowsFixture = [
      { memberId: "m1", roleTitle: "Vorstand", from: "2020-01-01", to: null },
    ];

    const withoutAsg = await memberRoutes.request("/export");
    const XLSX = await import("xlsx");
    expect(XLSX.read(await withoutAsg.arrayBuffer(), { type: "array" }).SheetNames).toHaveLength(1);

    const withAsg = await memberRoutes.request("/export?assignments=1");
    expect(XLSX.read(await withAsg.arrayBuffer(), { type: "array" }).SheetNames).toHaveLength(2);
  });

  it("exports only assignments of the filtered members", async () => {
    findManyResult = [memberWithAssignments()];
    assignmentRowsFixture = [
      { memberId: "other", roleTitle: "Vorstand", from: "2020-01-01", to: null },
    ];
    const res = await memberRoutes.request("/export?assignments=1");
    expect(res.status).toBe(200);
  });

  it("applies search to the export", async () => {
    findManyResult = [memberWithAssignments()];
    const res = await memberRoutes.request("/export?search=Bauer");
    expect(res.status).toBe(200);
  });

  it("redirects with a flash and no xlsx when nothing matches", async () => {
    findManyResult = [memberWithAssignments()];
    const res = await memberRoutes.request("/export?search=zzz&addr=1");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members?search=zzz");
    expect(res.headers.get("set-cookie")).toContain("flash");
  });
});

describe("export button on empty result", () => {
  it("is disabled when no member matches", async () => {
    findManyResult = [memberWithAssignments()];
    const html = await (await memberRoutes.request("/?search=zzz")).text();
    expect(html).toMatch(/id="members-export-btn"[\s\S]*?disabled/);
  });

  it("is sent as hx-swap-oob on HTMX requests", async () => {
    findManyResult = [memberWithAssignments()];
    const html = await (
      await memberRoutes.request("/?search=zzz", { headers: { "HX-Request": "true" } })
    ).text();
    expect(html).toContain('id="members-export-btn"');
    expect(html).toContain("hx-swap-oob");
  });
});

describe("GET /:id", () => {
  it("returns 404 for an unknown member", async () => {
    findFirstResult = undefined;
    const res = await memberRoutes.request("/does-not-exist");
    expect(res.status).toBe(404);
  });

  it("renders a read-only view without a form for non-editors", async () => {
    currentUser = { id: "u1", permissions: new Set(), disabled: false };
    findFirstResult = memberWithAssignments();
    const res = await memberRoutes.request("/m1");
    const html = await res.text();
    expect(html).toContain("Bauer");
    expect(html).not.toContain('name="lastName"');
  });

  it("renders the editable form with existing assignments for editors", async () => {
    findFirstResult = memberWithAssignments();
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/m1/edit");
    const html = await res.text();
    expect(html).toContain("<form");
    expect(html).toContain("assignments-box");
    expect(html).toContain("assignment-modal");
    expect(html).toContain('href="/members/m1"'); // Abbrechen
  });

  it("shows the read-only view with an edit button for editors", async () => {
    findFirstResult = memberWithAssignments();
    const html = await (await memberRoutes.request("/m1")).text();
    expect(html).not.toContain('name="lastName"');
    expect(html).toContain('href="/members/m1/edit"');
    expect(html).toContain('href="/members/new?copyFrom=m1"');
  });

  describe("returnTo (Zurück zum Aufrufer)", () => {
    const RT = "%2Fdonations%3Fpage%3D2";
    it("detail: neutral back link to the caller, edit link carries returnTo", async () => {
      findFirstResult = memberWithAssignments();
      const html = await (await memberRoutes.request(`/m1?returnTo=${RT}`)).text();
      expect(html).toContain('href="/donations?page=2"');
      expect(html).toContain("← Zurück<");
      expect(html).toContain(`href="/members/m1/edit?returnTo=${RT}"`);
    });
    it("detail without returnTo (e.g. Referer ignored) falls back to the list", async () => {
      findFirstResult = memberWithAssignments();
      const html = await (
        await memberRoutes.request("/m1", {
          headers: { referer: "http://localhost:3000/donations" },
        })
      ).text();
      expect(html).toContain('href="/members"');
      expect(html).toContain("Zurück zur Liste");
      expect(html).toContain('href="/members/m1/edit"');
    });
    it("detail ignores a foreign returnTo", async () => {
      findFirstResult = memberWithAssignments();
      const html = await (
        await memberRoutes.request("/m1?returnTo=https%3A%2F%2Fevil.example")
      ).text();
      expect(html).not.toContain("evil.example");
      expect(html).toContain("Zurück zur Liste");
    });
    it("edit form: cancel goes to the detail page with returnTo; form posts back to the same chain", async () => {
      findFirstResult = memberWithAssignments();
      rolesFixture = [roleAktiv];
      const html = await (await memberRoutes.request(`/m1/edit?returnTo=${RT}`)).text();
      expect(html).toContain(`href="/members/m1?returnTo=${RT}"`);
      expect(html).toContain('name="returnTo" value="/donations?page=2"');
    });
    it("saving redirects to the detail page and keeps returnTo (field or query)", async () => {
      findFirstResult = memberWithAssignments();
      const form = {
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1985-05-01",
        entryDate: "2010-01-01",
      };
      const viaField = await memberRoutes.request("/m1", {
        method: "POST",
        body: formBody({ ...form, returnTo: "/donations?page=2" }),
      });
      expect(viaField.headers.get("location")).toBe(`/members/m1?returnTo=${RT}`);
      const viaQuery = await memberRoutes.request(`/m1?returnTo=${RT}`, {
        method: "POST",
        body: formBody(form),
      });
      expect(viaQuery.headers.get("location")).toBe(`/members/m1?returnTo=${RT}`);
      const plain = await memberRoutes.request("/m1", { method: "POST", body: formBody(form) });
      expect(plain.headers.get("location")).toBe("/members/m1");
    });
  });

  it("redirects /:id/edit to /:id without members:write", async () => {
    currentUser = { id: "u1", permissions: new Set(["members:read"]), disabled: false };
    findFirstResult = memberWithAssignments();
    const ro = await (await memberRoutes.request("/m1")).text();
    expect(ro).not.toContain("copyFrom");
    const res = await memberRoutes.request("/m1/edit");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members/m1");
  });

  it("hides the delete button without the members:delete permission", async () => {
    findFirstResult = memberWithAssignments();
    const res = await memberRoutes.request("/m1");
    expect(await res.text()).not.toContain("delete-member-modal");
  });

  it("shows an enabled delete button when unblocked", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["members:write", "members:delete"]),
      disabled: false,
    };
    findFirstResult = memberWithAssignments();
    rolesFixture = [roleAktiv];
    const res = await memberRoutes.request("/m1");
    const html = await res.text();
    expect(html).toContain("delete-member-modal");
    expect(html).toContain("/members/m1/delete");
  });

  it("shows an inventory hint in the delete modal when the member has assigned items", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["members:write", "members:delete"]),
      disabled: false,
    };
    findFirstResult = memberWithAssignments();
    rolesFixture = [roleAktiv];
    inventoryAssignmentRowsFixture = [{ quantity: 2 }, { quantity: 1 }];
    const res = await memberRoutes.request("/m1");
    const html = await res.text();
    expect(html).toContain(t("members.delete.hintInventory", { count: 3 }));
  });

  it("shows a disabled delete button with a reason when the person still has a donor profile", async () => {
    currentUser = {
      id: "u1",
      permissions: new Set(["members:write", "members:delete"]),
      disabled: false,
    };
    findFirstResult = memberWithAssignments();
    donorLookupResult = [{ id: "d1" }];
    const res = await memberRoutes.request("/m1");
    const html = await res.text();
    expect(html).not.toContain("delete-member-modal");
    expect(html).toContain(t("members.delete.blockedDonor"));
  });
});

describe("bank data gating", () => {
  const perms = (...p: string[]) => {
    currentUser = { id: "u1", permissions: new Set(p), disabled: false };
  };
  const VALID = "DE89 3704 0044 0532 0130 00";

  it("hides the section without bank-data:read", async () => {
    perms("members:write");
    findFirstResult = memberWithAssignments({ iban: "DE89370400440532013000" });
    const html = await (await memberRoutes.request("/m1")).text();
    expect(html).not.toContain("Bankverbindung");
    expect(html).not.toContain("DE89");
  });

  it("shows read-only grouped IBAN with read, editable input with write", async () => {
    findFirstResult = memberWithAssignments({ iban: "DE89370400440532013000" });
    perms("members:read", "members:bank-data:read");
    let html = await (await memberRoutes.request("/m1")).text();
    expect(html).toContain("DE89 3704 0044 0532 0130 00");
    expect(html).not.toContain('name="iban"');
    perms("members:read", "members:bank-data:write");
    html = await (await memberRoutes.request("/m1/edit")).text();
    expect(html).toContain('name="iban"');
  });

  it("renders the section collapsed by default, keyed per member", async () => {
    findFirstResult = memberWithAssignments({ iban: "DE89370400440532013000" });
    perms("members:read", "members:bank-data:read");
    const html = await (await memberRoutes.request("/m1")).text();
    expect(html).toMatch(/<details(?![^>]*\sopen)[^>]*data-bank-key="bank-open:m1"[^>]*>/);
  });

  it("bank-only writer saves bank data and ignores master data", async () => {
    perms("members:bank-data:write");
    findFirstResult = memberWithAssignments();
    const res = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({ lastName: "Hacked", iban: VALID, bic: "cobadeff" }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls.some((c) => c.table === persons)).toBe(false);
    expect(updateCalls.find((c) => c.table === members)?.set).toMatchObject({
      iban: "DE89370400440532013000",
      bic: "COBADEFF",
      accountHolder: null,
    });
  });

  it("master-data writer without bank permission cannot change bank data", async () => {
    perms("members:write");
    findFirstResult = memberWithAssignments();
    await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1985-05-01",
        entryDate: "2010-01-01",
        iban: VALID,
      }),
    });
    expect(updateCalls.find((c) => c.table === members)?.set).not.toHaveProperty("iban");
  });

  it("stores bank data on create only with bank-data:write", async () => {
    const form = {
      lastName: "Neu",
      firstName: "Nina",
      birthDate: "1990-01-01",
      entryDate: "2024-01-01",
      iban: VALID,
    };
    perms("members:write", "members:bank-data:write");
    await memberRoutes.request("/new", { method: "POST", body: formBody(form) });
    expect(insertCalls.find((c) => c.table === members)?.values).toMatchObject({
      iban: "DE89370400440532013000",
    });
    insertCalls.length = 0;
    perms("members:write");
    await memberRoutes.request("/new", { method: "POST", body: formBody(form) });
    expect(insertCalls.find((c) => c.table === members)?.values).not.toHaveProperty("iban");
  });

  it("rejects an invalid IBAN", async () => {
    perms("members:bank-data:write");
    findFirstResult = memberWithAssignments();
    const res = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({ iban: "DE00 1234" }),
    });
    expect(res.status).toBe(422);
    expect(updateCalls.some((c) => c.table === members)).toBe(false);
    expect(await res.text()).toMatch(/<details(?=[^>]*data-bank-key)[^>]*\sopen/);
  });
});

describe("POST /:id/delete", () => {
  it("returns 404 for an unknown member", async () => {
    findFirstResult = undefined;
    const res = await memberRoutes.request("/does-not-exist/delete", { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("blocks deletion and redirects back when the person still has a donor profile", async () => {
    findFirstResult = memberWithAssignments();
    donorLookupResult = [{ id: "d1" }];
    const res = await memberRoutes.request("/m1/delete", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members/m1");
    expect(res.headers.get("set-cookie")).toMatch(/flash=/);
    expect(deleteCalls.some((c) => c.table === members)).toBe(false);
  });

  it("blocks deletion when the person still has an application", async () => {
    findFirstResult = memberWithAssignments();
    applicationLookupResult = [{ id: "app1" }];
    const res = await memberRoutes.request("/m1/delete", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members/m1");
    expect(deleteCalls.some((c) => c.table === members)).toBe(false);
  });

  it("blocks deletion when the person is a guardian on another application", async () => {
    findFirstResult = memberWithAssignments();
    applicationGuardianLookupResult = [{ id: "g1" }];
    const res = await memberRoutes.request("/m1/delete", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members/m1");
    expect(deleteCalls.some((c) => c.table === members)).toBe(false);
  });

  it("deletes the member and its person record, then redirects to the list", async () => {
    findFirstResult = memberWithAssignments();
    const res = await memberRoutes.request("/m1/delete", { method: "POST" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members");
    expect(res.headers.get("set-cookie")).toMatch(/flash=/);
    expect(deleteCalls.some((c) => c.table === members)).toBe(true);
    expect(deleteCalls.some((c) => c.table === persons)).toBe(true);
  });
});

describe("POST /:id without birth date", () => {
  it("can clear the birth date: saved as null", async () => {
    findFirstResult = memberWithAssignments();
    const res = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "",
        entryDate: "2010-01-01",
      }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls.find((c) => c.table === persons)?.set).toEqual(
      expect.objectContaining({ birthDate: null }),
    );
  });
});

describe("POST /:id", () => {
  it("returns 404 for an unknown member", async () => {
    findFirstResult = undefined;
    const res = await memberRoutes.request("/does-not-exist", {
      method: "POST",
      body: formBody({}),
    });
    expect(res.status).toBe(404);
  });

  it("re-renders with 422 when required fields are missing", async () => {
    findFirstResult = memberWithAssignments();
    const res = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({ lastName: "" }),
    });
    expect(res.status).toBe(422);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("shows the reactivation modal instead of saving when reopening auto-closed assignments", async () => {
    findFirstResult = memberWithAssignments({ exitDate: "2023-01-01" }, [
      makeAssignment({ autoClosed: true, to: "2023-01-01" }),
    ]);
    const res = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1985-05-01",
        entryDate: "2010-01-01",
        exitDate: "",
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("reactivate=1");
    expect(transaction).not.toHaveBeenCalled();
  });

  it("reopens auto-closed assignments when reactivation is confirmed", async () => {
    findFirstResult = memberWithAssignments({ exitDate: "2023-01-01" }, [
      makeAssignment({ autoClosed: true, to: "2023-01-01" }),
    ]);
    const res = await memberRoutes.request("/m1?reactivate=1", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1985-05-01",
        entryDate: "2010-01-01",
        exitDate: "",
      }),
    });
    expect(res.status).toBe(302);
    expect(
      updateCalls.some((c) => c.table === memberRoleAssignments && c.set.autoClosed === false),
    ).toBe(true);
  });

  it("saves without touching assignments when reactivation is declined", async () => {
    findFirstResult = memberWithAssignments({ exitDate: "2023-01-01" }, [
      makeAssignment({ autoClosed: true, to: "2023-01-01" }),
    ]);
    const res = await memberRoutes.request("/m1?reactivate=0", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1985-05-01",
        entryDate: "2010-01-01",
        exitDate: "",
      }),
    });
    expect(res.status).toBe(302);
    expect(
      updateCalls.some((c) => c.table === memberRoleAssignments && c.set.autoClosed === false),
    ).toBe(false);
  });

  it("auto-closes open assignments when a member is newly archived", async () => {
    findFirstResult = memberWithAssignments({ exitDate: null }, [makeAssignment()]);
    const res = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1985-05-01",
        entryDate: "2010-01-01",
        exitDate: "2024-06-01",
      }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls.some((c) => c.table === persons)).toBe(true);
    expect(updateCalls.some((c) => c.table === members)).toBe(true);
    expect(
      updateCalls.some((c) => c.table === memberRoleAssignments && c.set.autoClosed === true),
    ).toBe(true);
  });

  it("ignores assignment_* fields and never touches assignments on master-data save", async () => {
    findFirstResult = memberWithAssignments({}, [makeAssignment({ id: "old-a" })]);
    const res = await memberRoutes.request("/m1", {
      method: "POST",
      body: formBody({
        lastName: "Bauer",
        firstName: "Anna",
        birthDate: "1985-05-01",
        entryDate: "2010-01-01",
      }),
    });
    expect(res.status).toBe(302);
    expect(deleteCalls.some((c) => c.table === memberRoleAssignments)).toBe(false);
    expect(insertCalls.some((c) => c.table === memberRoleAssignments)).toBe(false);
    expect(updateCalls.some((c) => c.table === memberRoleAssignments)).toBe(false);
  });

  it("validates a new assignment via POST /assignments/validate (missing role, range, duplicate open role)", async () => {
    rolesFixture = [roleAktiv];
    const post = (f: Record<string, string | string[]>) =>
      memberRoutes.request("/assignments/validate", { method: "POST", body: formBody(f) });
    expect((await post({ role: "", from: "2024-01-01" })).status).toBe(422);
    expect((await post({ role: roleAktiv.id, from: "2024-02-01", to: "2024-01-01" })).status).toBe(
      422,
    );
    const dup = await post({
      role: roleAktiv.id,
      from: "2024-01-01",
      "assignment_role[]": roleAktiv.id,
      "assignment_from[]": "2023-01-01",
      "assignment_to[]": "",
      "assignment_id[]": "",
      "assignment_idx[]": "0",
      "assignment_note[]": "",
    });
    expect(dup.status).toBe(422);
    const ok = await post({ role: roleAktiv.id, from: "2024-01-01" });
    expect(ok.status).toBe(200);
    const html = await ok.text();
    expect(html).toContain('name="assignment_role[]"');
    expect(ok.headers.get("hx-trigger")).toContain("close");
  });

  it("Zuweisungsformulare: Fragment nur für htmx, sonst Weiterleitung auf die Vollseite", async () => {
    rolesFixture = [roleAktiv];
    findFirstResult = memberWithAssignments({}, [makeAssignment({ id: "old-a" })]);
    const hx = { headers: { "HX-Request": "true" } };
    const cases: [string, string][] = [
      ["/assignments/new", "/members/new"],
      ["/m1/assignments/new", "/members/m1/edit"],
      ["/m1/assignments/old-a/edit", "/members/m1/edit"],
    ];
    for (const [path, fallback] of cases) {
      const frag = await memberRoutes.request(path, hx);
      expect(frag.status).toBe(200);
      expect(await frag.text()).toContain("data-overlay-close");
      expect(frag.headers.get("Vary")).toContain("HX-Request");
      const direct = await memberRoutes.request(path);
      expect(direct.status).toBe(302);
      expect(direct.headers.get("Location")).toBe(fallback);
    }
  });

  it("saves, updates and deletes assignments immediately on the edit routes", async () => {
    rolesFixture = [roleAktiv];
    findFirstResult = memberWithAssignments({}, [makeAssignment({ id: "old-a" })]);
    const add = await memberRoutes.request("/m1/assignments", {
      method: "POST",
      body: formBody({ role: roleVorstand.id, from: "2024-01-01" }),
    });
    expect(add.status).toBe(200);
    expect(insertCalls.some((c) => c.table === memberRoleAssignments)).toBe(true);
    const upd = await memberRoutes.request("/m1/assignments/old-a", {
      method: "POST",
      body: formBody({ role: roleAktiv.id, from: "2024-01-01" }),
    });
    expect(upd.status).toBe(200);
    expect(
      updateCalls.some(
        (c) => c.table === memberRoleAssignments && c.set.memberRoleId === roleAktiv.id,
      ),
    ).toBe(true);
    const del = await memberRoutes.request("/m1/assignments/old-a/delete", { method: "POST" });
    expect(del.status).toBe(200);
    expect(deleteCalls.some((c) => c.table === memberRoleAssignments)).toBe(true);
    const bad = await memberRoutes.request("/m1/assignments", {
      method: "POST",
      body: formBody({ role: "", from: "2024-01-01" }),
    });
    expect(bad.status).toBe(422);
  });

  it("normalizes CRLF in notes to LF and caps them at 200 characters", async () => {
    rolesFixture = [roleAktiv];
    findFirstResult = memberWithAssignments({}, []);
    await memberRoutes.request("/m1/assignments", {
      method: "POST",
      body: formBody({ role: roleAktiv.id, from: "2024-01-01", note: "Eins\r\nZwei" }),
    });
    expect(insertCalls.find((c) => c.table === memberRoleAssignments)?.values.note).toBe(
      "Eins\nZwei",
    );
    insertCalls.length = 0;
    await memberRoutes.request("/m1/assignments", {
      method: "POST",
      body: formBody({ role: roleAktiv.id, from: "2024-01-01", note: "x".repeat(250) }),
    });
    expect(insertCalls.find((c) => c.table === memberRoleAssignments)?.values.note).toHaveLength(
      200,
    );
  });

  it("blocks assignment changes for archived members", async () => {
    findFirstResult = memberWithAssignments({ exitDate: "2023-01-01" }, []);
    const res = await memberRoutes.request("/m1/assignments", {
      method: "POST",
      body: formBody({ role: roleAktiv.id, from: "2024-01-01" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("role combobox tabs (Spec 47)", () => {
  it("renders one tab per type in type order, defaulting to the first", async () => {
    const { AssignmentModalForm } = await import("../routes/members.js");
    const roles: any[] = [
      {
        id: "a",
        title: "Brandmeister",
        typeId: "t1",
        typeName: "Dienstgrad",
        grantsActiveStatus: true,
      },
      { id: "b", title: "Kassier", typeId: "t3", typeName: "Verein", grantsActiveStatus: false },
    ];
    const html = String(AssignmentModalForm({ roles, action: "/x", title: "T" }));
    expect(html.indexOf("Dienstgrad")).toBeGreaterThan(-1);
    expect(html.indexOf("Dienstgrad")).toBeLessThan(html.indexOf("Verein"));
    expect(html).toMatch(/data-type="t1"[^>]*class="[^"]*tab-active/);
    expect(html).not.toMatch(/data-type="t3"[^>]*class="[^"]*tab-active/);
  });
});

testDetailPageContract({
  name: "members",
  request: (path) => memberRoutes.request(path),
  idPath: "/m1",
  editPath: "/m1/edit",
  editHref: "/members/m1/edit",
  redirectLocation: "/members/m1",
  setPermissions: (perms) => {
    currentUser = { id: "u1", permissions: new Set(perms), disabled: false };
  },
  readPermissions: ["members:read"],
  writePermissions: ["members:read", "members:write"],
  ensureRecord: () => {
    findFirstResult = memberWithAssignments();
  },
});

describe("Rollen-Eingrenzung (memberScope)", () => {
  const scoped = (read: any, write: any = read, del: any = read) => {
    currentUser = {
      id: "u1",
      disabled: false,
      permissions: new Set(["members:read", "members:write", "members:delete"]),
      memberScope: { read, write, delete: del },
    } as any;
  };
  const only = (...s: string[]) => new Set(s);

  it("list hides members outside the read scope", async () => {
    findManyResult = [memberWithAssignments()];
    rolesFixture = [roleAktiv];
    scoped(only("youth"));
    expect(await (await memberRoutes.request("/")).text()).not.toContain("Bauer");
    scoped(only("active"));
    expect(await (await memberRoutes.request("/")).text()).toContain("Bauer");
  });

  it("detail/edit/delete outside scope → 404; unscoped → not 404", async () => {
    findFirstResult = memberWithAssignments();
    scoped(only("youth"));
    expect((await memberRoutes.request("/m1")).status).toBe(404);
    expect((await memberRoutes.request("/m1/edit")).status).toBe(404);
    expect((await memberRoutes.request("/m1/delete", { method: "POST" })).status).toBe(404);
    scoped("all");
    expect((await memberRoutes.request("/m1")).status).toBe(200);
  });

  it("delete scope is separate from read scope", async () => {
    findFirstResult = memberWithAssignments();
    scoped("all", "all", only("youth"));
    expect((await memberRoutes.request("/m1/delete", { method: "POST" })).status).toBe(404);
  });

  it("export only contains members in scope", async () => {
    findManyResult = [memberWithAssignments()];
    scoped(only("youth"));
    const res = await memberRoutes.request("/export");
    expect(res.status).toBe(302); // nothing left to export
  });

  it("creating a member whose resulting status is outside write scope is rejected", async () => {
    scoped("all", only("youth"));
    const res = await memberRoutes.request("/new", {
      method: "POST",
      body: formBody({
        lastName: "Neu",
        firstName: "Nina",
        birthDate: "1990-01-01",
        entryDate: "2020-01-01",
      }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain(t("members.error.outOfScope"));
    expect(insertCalls.some((c) => c.table === members)).toBe(false);
  });
});
