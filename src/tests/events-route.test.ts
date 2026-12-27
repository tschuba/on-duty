import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { formBody } from "./test-utils.js";
import { testDetailPageContract } from "./detail-page-contract.js";
import { t } from "../i18n/index.js";

process.env.ORG_NAME = "Test Feuerwehr";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.APP_TIMEZONE = "Europe/Berlin";

let eventsFindManyResult: any[] = [];
let eventFindFirstResult: any = undefined;
let publicEnabled = "true";
vi.mock("../lib/settings.js", () => ({
  getSettings: async () => ({ eventsPublicEnabled: publicEnabled }),
  setSetting: vi.fn(),
}));
let tagRows: { tag: string }[] = [];
let rolesRows: { id: string; name: string }[] = [];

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
  cb({ insert, update, delete: del, select: vi.fn(() => selectChain([])) }),
);

// select() chain used by eventTagVocabulary (select({tag}).from(eventTags).innerJoin(events).where(...))
// and loadRoles (select({id,name}).from(appRoles).orderBy(...)) — same thenable chain covers both.
function selectChain(result: any[]) {
  const chain: any = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() =>
      Object.assign(Promise.resolve(result), { limit: vi.fn(() => Promise.resolve(result)) }),
    ),
    leftJoin: vi.fn(() => chain),
    then: (resolve: any) => Promise.resolve(result).then(resolve),
  };
  return chain;
}

vi.mock("../db/index.js", () => ({
  db: {
    query: {
      events: {
        findMany: vi.fn(() => Promise.resolve(eventsFindManyResult)),
        findFirst: vi.fn(() => Promise.resolve(eventFindFirstResult)),
      },
    },
    select: vi.fn((cols: any) => {
      if (cols && "name" in cols) return selectChain(rolesRows);
      return selectChain(tagRows);
    }),
    insert,
    update,
    delete: del,
    transaction,
  },
}));

let currentUser = {
  id: "u1",
  permissions: new Set(["events:manage"]),
  roleIds: new Set<string>(),
  disabled: false,
};

vi.mock("../middleware/auth.js", async () => {
  const actual = await vi.importActual<any>("../middleware/auth.js");
  return {
    ...actual,
    requireAuth: (required?: any) => async (c: any, next: any) => {
      if (required) {
        const req = Array.isArray(required) ? required : [required];
        if (!req.every((p: string) => currentUser.permissions.has(p)))
          return c.text("forbidden", 403);
      }
      c.set("user", currentUser);
      await next();
    },
  };
});

// Schnellantwort: Mitglied/Einladung/Speichern gezielt steuerbar, sonst echtes Verhalten.
const rsvpMocks = vi.hoisted(() => ({
  memberForUser: vi.fn(),
  invitedMembers: vi.fn(),
  setRsvp: vi.fn(),
}));
vi.mock("../lib/events.js", async () => {
  const actual = await vi.importActual<any>("../lib/events.js");
  rsvpMocks.memberForUser.mockImplementation(actual.memberForUser);
  rsvpMocks.invitedMembers.mockImplementation(actual.invitedMembers);
  rsvpMocks.setRsvp.mockImplementation(actual.setRsvp);
  return { ...actual, ...rsvpMocks };
});

const { eventRoutes } = await import("../routes/events.js");

beforeEach(() => {
  vi.clearAllMocks();
  insertCalls.length = 0;
  updateCalls.length = 0;
  deleteCalls.length = 0;
  eventsFindManyResult = [];
  eventFindFirstResult = undefined;
  tagRows = [];
  rolesRows = [];
  currentUser = {
    id: "u1",
    permissions: new Set(["events:manage"]),
    roleIds: new Set<string>(),
    disabled: false,
  };
});

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    id: "e1",
    title: "Übung",
    location: "Gerätehaus",
    description: null,
    allDay: false,
    startsAt: new Date("2026-11-15T17:00:00Z"),
    endsAt: new Date("2026-11-15T19:00:00Z"),
    visibility: "loggedIn",
    tags: [],
    invitees: [],
    ...overrides,
  };
}

describe("GET /events", () => {
  it("renders the event list", async () => {
    eventsFindManyResult = [makeEvent()];
    const res = await eventRoutes.request("/");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Übung");
    expect(body).toContain("Gerätehaus");
  });

  it("renders the copy-link button for managers when public", async () => {
    eventsFindManyResult = [makeEvent()];
    const body = await (await eventRoutes.request("/")).text();
    expect(body).toContain('data-url="http://localhost:3000/events/public"');
    expect(body).toContain("navigator.clipboard.writeText");
  });

  it("marks a members-event without invitees with the orphan badge for managers", async () => {
    eventsFindManyResult = [makeEvent({ visibility: "members", invitees: [] })];
    const body = await (await eventRoutes.request("/")).text();
    expect(body).toContain(t("events.orphanMembers"));
  });

  it("renders calendar and list together", async () => {
    eventsFindManyResult = [makeEvent()];
    const body = await (await eventRoutes.request("/")).text();
    expect(body).toContain("ev-calendar");
    expect(body).toContain("data-date=");
  });

  it("puts the calendar switch in the header and the tag filter in the navbar dialog (no filter bar)", async () => {
    eventsFindManyResult = [makeEvent()];
    const body = await (await eventRoutes.request("/")).text();
    expect(body).toContain('id="ev-switch"');
    expect(body).not.toContain("ev-cal-toggle");
    expect(body).toContain("data-page-filter");
    expect(body).not.toContain(`class="filter-bar`);
    // ein Element, nicht zwei: Mobil und Desktop teilen sich den Schalter
    expect(body.match(/id="ev-switch"/g)).toHaveLength(1);
  });

  it("returns only the rows of a month for ?rows=", async () => {
    eventsFindManyResult = [makeEvent()];
    const body = await (await eventRoutes.request("/?rows=1999-01")).text();
    expect(body).not.toContain("<tr");
  });

  it("loads the calendar as a module from /js and ships the data as JSON", async () => {
    eventsFindManyResult = [makeEvent()];
    const body = await (await eventRoutes.request("/")).text();
    expect(body).toContain('<script type="module" src="/js/events-calendar.min.js"');
    expect(body).toContain('id="ev-data"');
    expect(body).not.toContain("jump(cfg.focus");
  });

  // Das Verhalten steckt im Browser-Modul; die Zusagen bleiben als Quelltext-Prüfung erhalten.
  it("does not rewrite the URL on initial load, only after scrolling", () => {
    const src = readFileSync(new URL("../browser/events-calendar.ts", import.meta.url), "utf8");
    expect(src).toContain("jump(cfg.focus, true)");
    expect(src).toContain("if (!initial) setUrl()");
  });

  it("grows the month window while the page is not scrollable", () => {
    const src = readFileSync(new URL("../browser/events-calendar.ts", import.meta.url), "utf8");
    expect(src).toContain("async function ensureWindow(i: number, extra = 0)");
    expect(src).toContain("const fill = (i: number, extra: number)");
    expect(src).toContain("months.slice(Math.max(0, i - 1), i + 3 + extra)"); // Vorlauf: Fenster springt am Ende nicht
  });

  it("hides the create action without events:manage", async () => {
    currentUser = { ...currentUser, permissions: new Set() };
    const body = await (await eventRoutes.request("/")).text();
    expect(body).not.toContain("/events/new");
  });
});

describe("event place in lists", () => {
  const coords = { latitude: "48.100000", longitude: "11.500000" };
  it("links the location to OSM with coordinates, falls back to text and to 'Auf Karte'", async () => {
    eventsFindManyResult = [makeEvent(coords)];
    const body = await (await eventRoutes.request("/")).text();
    expect(body).toMatch(
      /<a href="https:\/\/www\.openstreetmap\.org\/\?mlat=48\.100000&(amp;)?mlon=11\.500000[^"]*" target="_blank" rel="noopener"[^>]*>(<span[^>]*><\/span>)?Gerätehaus<\/a>/,
    );
    expect(body).toContain("event.stopPropagation()");
    eventsFindManyResult = [makeEvent({ ...coords, location: null })];
    expect(await (await eventRoutes.request("/")).text()).toContain(t("events.location.onMap"));
    eventsFindManyResult = [makeEvent({ visibility: "public", ...coords })];
    expect(await (await eventRoutes.request("/public")).text()).toContain("mlat=48.100000");
    eventsFindManyResult = [makeEvent()];
    expect(await (await eventRoutes.request("/")).text()).not.toContain("openstreetmap.org");
  });
});

describe("GET /events/:id map", () => {
  it("shows the map and OSM link only with coordinates", async () => {
    eventFindFirstResult = makeEvent({ latitude: "48.100000", longitude: "11.500000" });
    const body = await (await eventRoutes.request("/e1")).text();
    expect(body).toContain('id="location-view-map"');
    expect(body).toContain("openstreetmap.org");
    eventFindFirstResult = makeEvent();
    expect(await (await eventRoutes.request("/e1")).text()).not.toContain("location-view-map");
  });
});

describe("GET /events/public", () => {
  it("is 404 when disabled", async () => {
    publicEnabled = "false";
    const res = await eventRoutes.request("/public");
    publicEnabled = "true";
    expect(res.status).toBe(404);
  });
  it("is reachable without auth and renders cards with description", async () => {
    eventsFindManyResult = [makeEvent({ visibility: "public", description: "Kurzbeschreibung" })];
    const res = await eventRoutes.request("/public");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("Übung");
    expect(body).toContain("Kurzbeschreibung");
    expect(body).toContain("bg-primary");
    expect(body).not.toContain("<table");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(body).toContain("webcal://localhost:3000/events/public.ics");
    expect(body).toContain("<svg");
    expect(body).toContain("<section");
  });
});

describe("GET /events/public.ics", () => {
  it("is 404 when disabled, else serves text/calendar", async () => {
    publicEnabled = "false";
    expect((await eventRoutes.request("/public.ics")).status).toBe(404);
    publicEnabled = "true";
    eventsFindManyResult = [makeEvent({ visibility: "public" })];
    const res = await eventRoutes.request("/public.ics");
    expect(res.headers.get("Content-Type")).toContain("text/calendar");
    expect(await res.text()).toContain("BEGIN:VEVENT");
  });
});

describe("GET /events/public/:id.ics", () => {
  it("is 404 when disabled or unknown, else serves a single VEVENT", async () => {
    publicEnabled = "false";
    expect((await eventRoutes.request("/public/e1.ics")).status).toBe(404);
    publicEnabled = "true";
    eventFindFirstResult = null;
    expect((await eventRoutes.request("/public/e1.ics")).status).toBe(404);
    eventFindFirstResult = makeEvent({ visibility: "public" });
    const res = await eventRoutes.request("/public/e1.ics");
    expect(res.headers.get("Content-Type")).toContain("text/calendar");
    expect(await res.text()).toContain("BEGIN:VEVENT");
  });
});

describe("GET /events/public?rows=", () => {
  it("returns card fragment with month heading and allDay text", async () => {
    eventsFindManyResult = [
      makeEvent({
        visibility: "public",
        allDay: true,
        startsAt: new Date("2026-11-14T23:00:00Z"),
        endsAt: new Date("2026-11-15T22:59:00Z"),
      }),
    ];
    const res = await eventRoutes.request("/public?rows=2026-11");
    const body = await res.text();
    expect(body).toContain("November 2026");
    expect(body).toContain("NOV");
    expect(body).toContain("ganztägig");
    expect(body).not.toContain("<tr");
  });
});

describe("POST /events/new", () => {
  it("creates an event with tags", async () => {
    const res = await eventRoutes.request("/new", {
      method: "POST",
      body: formBody({
        title: "Neue Übung",
        startsAt: "2026-11-15T18:00",
        endsAt: "2026-11-15T20:00",
        visibility: "loggedIn",
        tags: "a,b",
      }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/events/new-id");
    expect(insertCalls[0].values.title).toBe("Neue Übung");
  });

  it("stores coordinates as latitude/longitude, null when empty, and rejects invalid ones", async () => {
    const body = {
      title: "X",
      startsAt: "2026-11-15T18:00",
      endsAt: "2026-11-15T20:00",
      visibility: "loggedIn",
    };
    await eventRoutes.request("/new", {
      method: "POST",
      body: formBody({ ...body, coordinates: "48.1, 11,5" }),
    });
    expect(insertCalls[0].values).toMatchObject({ latitude: "48.100000", longitude: "11.500000" });
    insertCalls.length = 0;
    await eventRoutes.request("/new", { method: "POST", body: formBody(body) });
    expect(insertCalls[0].values).toMatchObject({ latitude: null, longitude: null });
    const res = await eventRoutes.request("/new", {
      method: "POST",
      body: formBody({ ...body, coordinates: "junk" }),
    });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain(t("inventory.form.invalidCoordinate"));
  });

  it("rejects end before start", async () => {
    const res = await eventRoutes.request("/new", {
      method: "POST",
      body: formBody({
        title: "X",
        startsAt: "2026-11-15T20:00",
        endsAt: "2026-11-15T18:00",
        visibility: "loggedIn",
      }),
    });
    expect(res.status).toBe(422);
    const body = await res.text();
    expect(body).toContain(t("events.form.error.endBeforeStart"));
  });

  it("requires events:manage", async () => {
    currentUser = { ...currentUser, permissions: new Set() };
    const res = await eventRoutes.request("/new", {
      method: "POST",
      body: formBody({ title: "X" }),
    });
    expect(res.status).toBe(403);
  });
});

describe("POST /events/:id/edit", () => {
  it("updates an existing event", async () => {
    eventFindFirstResult = makeEvent();
    const res = await eventRoutes.request("/e1/edit", {
      method: "POST",
      body: formBody({
        title: "Geändert",
        startsAt: "2026-11-15T18:00",
        endsAt: "2026-11-15T20:00",
        visibility: "public",
      }),
    });
    expect(res.status).toBe(302);
    expect(updateCalls[0].set.title).toBe("Geändert");
  });

  it("updates coordinates and prefills them in the edit form", async () => {
    eventFindFirstResult = makeEvent({ latitude: "48.100000", longitude: "11.500000" });
    expect(await (await eventRoutes.request("/e1/edit")).text()).toContain(
      'value="48.100000, 11.500000"',
    );
    await eventRoutes.request("/e1/edit", {
      method: "POST",
      body: formBody({
        title: "G",
        startsAt: "2026-11-15T18:00",
        endsAt: "2026-11-15T20:00",
        visibility: "public",
        coordinates: "",
      }),
    });
    expect(updateCalls[0].set).toMatchObject({ latitude: null, longitude: null });
  });

  it("404s for an unknown event", async () => {
    eventFindFirstResult = undefined;
    const res = await eventRoutes.request("/missing/edit", {
      method: "POST",
      body: formBody({ title: "X" }),
    });
    expect(res.status).toBe(404);
  });
});

describe("returnTo (Zurück zum Aufrufer)", () => {
  const RT = "%2Fcash%3Fview%3Devents";
  it("detail: neutral back link to the caller; edit and mail-log links carry returnTo", async () => {
    eventFindFirstResult = makeEvent();
    const html = await (await eventRoutes.request(`/e1?returnTo=${RT}`)).text();
    expect(html).toContain('href="/cash?view=events"');
    expect(html).toContain("← Zurück<");
    expect(html).toContain(`/events/e1/edit?returnTo=${RT}`);
    expect(html).toContain(`/events/e1/mail-log?returnTo=${RT}`);
  });
  it("detail without returnTo keeps the list link", async () => {
    eventFindFirstResult = makeEvent();
    const html = await (await eventRoutes.request("/e1")).text();
    expect(html).toContain('href="/events"');
    expect(html).toContain("Zurück zur Liste");
  });
  it("detail ignores a foreign returnTo", async () => {
    eventFindFirstResult = makeEvent();
    const html = await (
      await eventRoutes.request("/e1?returnTo=https%3A%2F%2Fevil.example")
    ).text();
    expect(html).not.toContain("evil.example");
    expect(html).toContain("Zurück zur Liste");
  });
  it("edit form: cancel returns to the detail page with returnTo; saving redirects there", async () => {
    eventFindFirstResult = makeEvent();
    const html = await (await eventRoutes.request(`/e1/edit?returnTo=${RT}`)).text();
    expect(html).toContain(`href="/events/e1?returnTo=${RT}"`);
    const res = await eventRoutes.request(`/e1/edit?returnTo=${RT}`, {
      method: "POST",
      body: formBody({
        title: "Geändert",
        startsAt: "2026-11-15T18:00",
        endsAt: "2026-11-15T20:00",
        visibility: "public",
      }),
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`/events/e1?returnTo=${RT}`);
  });
  it("saving without returnTo redirects to the plain detail page", async () => {
    eventFindFirstResult = makeEvent();
    const res = await eventRoutes.request("/e1/edit", {
      method: "POST",
      body: formBody({
        title: "Geändert",
        startsAt: "2026-11-15T18:00",
        endsAt: "2026-11-15T20:00",
        visibility: "public",
      }),
    });
    expect(res.headers.get("location")).toBe("/events/e1");
  });
});

describe("POST /events/:id/delete", () => {
  it("rejects an active upcoming event with 422", async () => {
    eventFindFirstResult = makeEvent({
      startsAt: new Date("2999-01-01T10:00:00Z"),
      endsAt: new Date("2999-01-01T11:00:00Z"),
      cancelledAt: null,
    });
    const res = await eventRoutes.request("/e1/delete", { method: "POST" });
    expect(res.status).toBe(422);
    expect(deleteCalls.length).toBe(0);
  });
  it("deletes a cancelled event and redirects", async () => {
    eventFindFirstResult = makeEvent({
      startsAt: new Date("2999-01-01T10:00:00Z"),
      endsAt: new Date("2999-01-01T11:00:00Z"),
      cancelledAt: new Date(),
    });
    const res = await eventRoutes.request("/e1/delete", { method: "POST" });
    expect(res.status).toBe(204);
    expect(res.headers.get("HX-Redirect")).toBe("/events");
    expect(deleteCalls.length).toBe(1);
  });
  it("deletes a past event", async () => {
    eventFindFirstResult = makeEvent({
      cancelledAt: null,
      startsAt: new Date("2020-01-01T10:00:00Z"),
      endsAt: new Date("2020-01-01T11:00:00Z"),
    });
    expect((await eventRoutes.request("/e1/delete", { method: "POST" })).status).toBe(204);
  });
});

describe("event cancel / RSVP access", () => {
  it("cancel and rsvp management routes need events:manage", async () => {
    currentUser = { ...currentUser, permissions: new Set() };
    for (const [m, p] of [
      ["POST", "/e1/cancel"],
      ["POST", "/e1/uncancel"],
      ["POST", "/e1/rsvp/m1"],
      ["POST", "/e1/rsvp/m1/delete"],
      ["GET", "/e1/rsvp/candidates?q=abc"],
    ]) {
      expect((await eventRoutes.request(p, { method: m })).status, p).toBe(403);
    }
  });
  describe("GET /:id/rsvp/candidates (Bearbeiten: Nicht eingeladen)", () => {
    const row = (id: string, lastName: string) => ({ id, firstName: "Max", lastName });
    beforeEach(() => {
      eventFindFirstResult = makeEvent({ rsvpEnabled: true });
      rsvpMocks.invitedMembers.mockResolvedValue(["m1"]);
      tagRows = [row("m1", "Eingeladen"), row("m3", "Neu")] as any;
    });
    const get = async (q: string) =>
      (await eventRoutes.request(`/e1/rsvp/candidates?edit=1&q=${q}`)).text();
    it("ohne edit=1: 403 (Hinzufügen nur in Bearbeiten)", async () => {
      expect((await eventRoutes.request("/e1/rsvp/candidates?q=max")).status).toBe(403);
      expect((await eventRoutes.request("/e1/rsvp/m3/row")).status).toBe(403);
    });
    it("unter 3 Zeichen: nichts", async () => {
      expect(await get("ma")).toBe("");
    });
    it("zeigt nur Mitglieder, die weder eingeladen noch eingetragen sind, mit Eintragen-Button", async () => {
      const html = await get("max");
      expect(html).toContain("Neu, Max");
      expect(html).not.toContain("Eingeladen, Max");
      expect(html).toContain("/e1/rsvp/m3/row?edit=1");
    });
    it("ohne Treffer: Hinweis statt Gruppe", async () => {
      tagRows = [row("m1", "Eingeladen")] as any;
      const html = await get("max");
      expect(html).toContain("data-cand-note");
      expect(html).not.toContain("data-cand-head");
    });
  });
  it("rsvp 404s when RSVP is disabled", async () => {
    eventFindFirstResult = makeEvent({ rsvpEnabled: false });
    const res = await eventRoutes.request("/e1/rsvp", {
      method: "POST",
      body: formBody({ status: "yes" }),
    });
    expect(res.status).toBe(404);
  });
  describe("POST /:id/rsvp/quick (Zu-/Absage aus der Liste)", () => {
    const post = (status: string) =>
      eventRoutes.request("/e1/rsvp/quick", { method: "POST", body: formBody({ status }) });
    beforeEach(() => {
      currentUser = { ...currentUser, permissions: new Set() };
      eventFindFirstResult = makeEvent({ rsvpEnabled: true });
      rsvpMocks.memberForUser.mockResolvedValue({ id: "m1", exitDate: null, deathDate: null });
      rsvpMocks.invitedMembers.mockResolvedValue(["m1"]);
      rsvpMocks.setRsvp.mockResolvedValue("ok");
    });
    it("saves the answer and redirects to the month of the event", async () => {
      const res = await post("yes");
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe("/events?month=2026-11");
      expect(rsvpMocks.setRsvp).toHaveBeenCalledWith("e1", "m1", "yes", false);
    });
    it("rejects unknown status and members who are not invited", async () => {
      expect((await post("maybe")).status).toBe(403);
      rsvpMocks.invitedMembers.mockResolvedValue(["other"]);
      expect((await post("no")).status).toBe(403);
      expect(rsvpMocks.setRsvp).not.toHaveBeenCalled();
    });
    it("404s when RSVP is disabled", async () => {
      eventFindFirstResult = makeEvent({ rsvpEnabled: false });
      expect((await post("yes")).status).toBe(404);
    });
    it("list shows the buttons only to invited members before the deadline", async () => {
      const open = makeEvent({
        rsvpEnabled: true,
        startsAt: new Date("2099-01-01T10:00:00Z"),
        endsAt: new Date("2099-01-01T12:00:00Z"),
        rsvpDeadline: null,
        maxParticipants: null,
        cancelledAt: null,
      });
      eventsFindManyResult = [open];
      expect(await (await eventRoutes.request("/")).text()).toContain(
        'action="/events/e1/rsvp/quick"',
      );
      eventsFindManyResult = [
        { ...open, visibility: "members", invitees: [{ memberId: "other" }] },
      ]; // nicht eingeladen
      expect(await (await eventRoutes.request("/")).text()).not.toContain("/rsvp/quick");
    });
  });
  it("saves RSVP settings on create", async () => {
    await eventRoutes.request("/new", {
      method: "POST",
      body: formBody({
        title: "X",
        startsAt: "2026-11-15T18:00",
        endsAt: "2026-11-15T20:00",
        visibility: "loggedIn",
        rsvpEnabled: "on",
        maxParticipants: "5",
      }),
    });
    expect(insertCalls[0].values).toMatchObject({
      rsvpEnabled: true,
      maxParticipants: 5,
      rsvpDeadline: null,
    });
  });
});

describe("GET /events/:id (read-only)", () => {
  const ev = {
    id: "e1",
    title: "Übung",
    location: null,
    description: null,
    allDay: false,
    startsAt: new Date("2026-11-15T18:00:00Z"),
    endsAt: new Date("2026-11-15T20:00:00Z"),
    visibility: "loggedIn",
    tags: [],
    invitees: [],
  };

  it("shows edit button only with events:manage", async () => {
    eventFindFirstResult = ev;
    expect(await (await eventRoutes.request("/e1")).text()).toContain('href="/events/e1/edit"');
    currentUser = { ...currentUser, permissions: new Set() };
    expect(await (await eventRoutes.request("/e1")).text()).not.toContain('href="/events/e1/edit"');
  });

  it("redirects /:id/edit to /:id without events:manage", async () => {
    eventFindFirstResult = ev;
    currentUser = { ...currentUser, permissions: new Set() };
    const res = await eventRoutes.request("/e1/edit");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/events/e1");
  });
});

testDetailPageContract({
  name: "events",
  request: (path) => eventRoutes.request(path),
  idPath: "/e1",
  editPath: "/e1/edit",
  editHref: "/events/e1/edit",
  redirectLocation: "/events/e1",
  setPermissions: (perms) => {
    currentUser = { ...currentUser, permissions: new Set(perms) };
  },
  readPermissions: [],
  writePermissions: ["events:manage"],
  ensureRecord: () => {
    eventFindFirstResult = {
      id: "e1",
      title: "Übung",
      location: null,
      description: null,
      allDay: false,
      startsAt: new Date("2026-11-15T18:00:00Z"),
      endsAt: new Date("2026-11-15T20:00:00Z"),
      visibility: "loggedIn",
      tags: [],
      invitees: [],
    };
  },
});

describe("GET /events/new visibility cards", () => {
  const k = (s: string) => t(`events.form.visibility.public.${s}` as any);
  async function render(enabled: string, indexing: boolean) {
    const { env } = await import("../env.js");
    publicEnabled = enabled;
    (env as any).EVENTS_PUBLIC_INDEXING = indexing;
    const body = await (await eventRoutes.request("/new")).text();
    publicEnabled = "true";
    (env as any).EVENTS_PUBLIC_INDEXING = false;
    return body;
  }
  it("orders cards loggedIn, members, public with loggedIn preselected", async () => {
    const body = await render("true", false);
    const order = ["loggedIn", "members", "public"].map((v) => body.indexOf(`value="${v}"`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(body).toMatch(/value="loggedIn"[^>]*checked/);
  });
  it("shows enabled text, personal-data note, no indexing by default", async () => {
    const body = await render("true", false);
    expect(body).toContain(k("warnEnabled"));
    expect(body).toContain(k("warnPersonal"));
    expect(body).not.toContain(k("warnDisabled"));
    expect(body).not.toContain(k("warnIndexing"));
  });
  it("shows indexing note only with enabled calendar and indexing", async () => {
    expect(await render("true", true)).toContain(k("warnIndexing"));
    expect(await render("false", true)).not.toContain(k("warnIndexing"));
  });
  it("shows disabled text when calendar is off", async () => {
    const body = await render("false", false);
    expect(body).toContain(k("warnDisabled"));
    expect(body).not.toContain(k("warnEnabled"));
  });
});

describe("Bearbeiten-Seite: Inline-Skripte", () => {
  it("jedes Skript ist syntaktisch gültig", async () => {
    eventFindFirstResult = makeEvent({ rsvpEnabled: true, invitees: [], tags: [] });
    const html = await (await eventRoutes.request("/e1/edit")).text();
    const scripts = [
      ...html.matchAll(
        /<script(?![^>]*\bsrc=)(?![^>]*application\/json)[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ].map((m) => m[1]);
    expect(scripts.length).toBeGreaterThan(0);
    for (const code of scripts) expect(() => new Function(code)).not.toThrow(); // Function parst nur, führt nichts aus
  });
});

describe("Bearbeiten-Seite: Anmeldungs-Skript (Einladen/Ausladen)", () => {
  it("Einladen und Ausladen halten Zeilen, Chips, Zähler und Warnung synchron", async () => {
    eventFindFirstResult = makeEvent({ rsvpEnabled: true, invitees: [], tags: [] });
    const html = await (await eventRoutes.request("/e1/edit")).text();
    const code = [
      ...html.matchAll(
        /<script(?![^>]*\bsrc=)(?![^>]*application\/json)[^>]*>([\s\S]*?)<\/script>/g,
      ),
    ]
      .map((m) => m[1])
      .find((c) => c.includes("data-rsvp-filter"))!;
    const sec = /#([\w-]+) tr\[data-name\]/.exec(code)![1];
    const win = new Window();
    const doc = win.document;
    doc.body.innerHTML = `<form id="event-form"></form><div id="event-members"><div data-picker><span data-picker-chips><span data-chip="m1"></span></span></div></div>
      <div id="${sec}"><h2><span class="badge">2</span></h2><span data-stat="open">2</span><input data-rsvp-filter>
      <table><tbody id="rsvp-rows"><tr data-id="m1" data-name="a"><td><button data-uninvite></button></td></tr><tr data-id="m2" data-name="b"></tr></tbody></table>
      <div id="rsvp-candidates"><table><tbody><tr data-cand="m3" data-full-name="Max Neu"></tr></tbody></table></div></div>`;
    (win as any).pickerAddChip = (root: any, id: string, name: string) => {
      const c = doc.createElement("span");
      c.setAttribute("data-chip", id);
      c.textContent = name;
      root.querySelector("[data-picker-chips]")!.appendChild(c);
      return true;
    };
    win.eval(code);
    const text = (sel: string) => doc.querySelector(sel)!.textContent;
    const unload = () => {
      const e = new win.Event("beforeunload", { cancelable: true });
      win.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(unload()).toBe(false);

    // Suchfeld geleert/zu kurz: Kandidatenliste verschwindet sofort
    const q = doc.querySelector("[data-rsvp-filter]") as any;
    q.value = "ma";
    q.dispatchEvent(new win.Event("input"));
    expect(doc.getElementById("rsvp-candidates")!.innerHTML).toBe("");
    doc.getElementById("rsvp-candidates")!.innerHTML =
      '<table><tbody><tr data-cand="m3" data-full-name="Max Neu"></tr></tbody></table>';

    // Ausladen: Zeile und Chip weg, Zähler -1
    (doc.querySelector("[data-uninvite]") as any).click();
    expect(doc.querySelector('#rsvp-rows tr[data-id="m1"]')).toBeNull();
    expect(doc.querySelector('[data-chip="m1"]')).toBeNull();
    expect([text(`#${sec} h2 .badge`), text("[data-stat=open]")]).toEqual(["1", "1"]);
    expect(unload()).toBe(true);

    // Einladen: Zeile kommt oben, Chip wird vorgemerkt, Kandidat verschwindet, Zähler +1
    const rows = doc.getElementById("rsvp-rows")!;
    const tr = doc.createElement("tr");
    tr.setAttribute("data-id", "m3");
    tr.setAttribute("data-name", "max neu");
    rows.prepend(tr); // insertAdjacentHTML verwirft <tr> in happy-dom
    rows.dispatchEvent(
      new win.CustomEvent("htmx:afterSwap", { bubbles: true, detail: { target: rows } }),
    );
    expect(doc.querySelector('[data-chip="m3"]')!.textContent).toBe("Max Neu");
    expect(doc.querySelector('[data-cand="m3"]')).toBeNull();
    expect([text(`#${sec} h2 .badge`), text("[data-stat=open]")]).toEqual(["2", "2"]);
  });
});
