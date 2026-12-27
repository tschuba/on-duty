import { describe, it, expect, vi, beforeEach } from "vitest";
import { formBody } from "./test-utils.js";

process.env.ORG_NAME = "Test Feuerwehr";
process.env.APP_TIMEZONE = "Europe/Berlin";

let selectResults: any[][] = [];
const inserts: any[] = [];
const updates: any[] = [];
const deletes: any[] = [];

function chain(result: any) {
  const c: any = Object.assign(Promise.resolve(result), {});
  for (const k of ["from", "where", "innerJoin", "orderBy"]) c[k] = vi.fn(() => c);
  return c;
}
vi.mock("../db/index.js", () => ({
  db: {
    select: vi.fn(() => chain(selectResults.shift() ?? [])),
    insert: vi.fn(() => ({
      values: vi.fn((v: any) => {
        inserts.push(v);
        return Promise.resolve();
      }),
    })),
    update: vi.fn(() => ({
      set: vi.fn((v: any) => ({
        where: vi.fn(() => {
          updates.push(v);
          return Promise.resolve();
        }),
      })),
    })),
    delete: vi.fn(() => ({
      where: vi.fn(() => {
        deletes.push(1);
        return Promise.resolve();
      }),
    })),
  },
}));

let perms = new Set<string>();
vi.mock("../middleware/auth.js", async () => {
  const actual = await vi.importActual<any>("../middleware/auth.js");
  return {
    ...actual,
    requireAuth: (required?: any) => async (c: any, next: any) => {
      const req = Array.isArray(required) ? required : required ? [required] : [];
      if (!req.every((p: string) => perms.has(p))) return c.text("forbidden", 403);
      c.set("user", { id: "u1", name: "T", permissions: perms, disabled: false });
      await next();
    },
  };
});

const { trainingRoutes, renderTraining } = await import("../routes/training.js");
const { Hono } = await import("hono");
const listApp = new Hono()
  .use(async (c, next) => {
    c.set("user" as never, { id: "u1", permissions: perms } as never);
    await next();
  })
  .get("/training", (c) => renderTraining(c as never));
const post = (path: string, fields: Record<string, string>) =>
  trainingRoutes.request(path, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: formBody(fields),
  });

beforeEach(() => {
  selectResults = [];
  inserts.length = 0;
  updates.length = 0;
  deletes.length = 0;
  perms = new Set(["training:read", "training:write", "training:delete"]);
});

describe("permissions", () => {
  it("403 without training:read (list and fragment)", async () => {
    perms = new Set(["members:read"]);
    const res = await trainingRoutes.request("/training");
    expect(res.status).toBe(403);
    expect((await trainingRoutes.request("/members/m1/training")).status).toBe(403);
  });
  it("write-only user may not delete", async () => {
    perms = new Set(["training:read", "training:write"]);
    expect((await post("/members/m1/training/t1/delete", {})).status).toBe(403);
    expect(deletes).toHaveLength(0);
  });
  it("read-only user may not create", async () => {
    perms = new Set(["training:read"]);
    expect((await post("/training", { title: "x", completedAt: "2020-01-01" })).status).toBe(403);
    expect(
      (await post("/members/m1/training/t1", { title: "x", completedAt: "2020-01-01" })).status,
    ).toBe(403);
  });
});

describe("create / update / delete", () => {
  it("updates a record and redirects to the member", async () => {
    selectResults = [
      [{ id: "t1" }],
      [
        { id: "cat1", title: "Truppmann", archived: false },
        { id: "cat2", title: "x", archived: false },
      ],
    ];
    const res = await post("/members/m1/training/t1", {
      title: " Truppmann ",
      completedAt: "2020-01-01",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members/m1");
    expect(updates[0]).toMatchObject({ trainingId: "cat1", completedAt: "2020-01-01" });
  });
  it("422 on invalid edit, nothing written", async () => {
    selectResults = [[{ id: "t1" }]];
    const res = await post("/members/m1/training/t1", { title: "", completedAt: "2020-01-01" });
    expect(res.status).toBe(422);
    expect(updates).toHaveLength(0);
  });
  it("edit page renders for an owned record, 404 otherwise", async () => {
    selectResults = [[{ id: "t1", title: "Truppmann", completedAt: "2020-01-01" }]];
    expect((await trainingRoutes.request("/members/m1/training/t1/edit")).status).toBe(200);
    selectResults = [[]];
    expect((await trainingRoutes.request("/members/m1/training/other/edit")).status).toBe(404);
  });
  it("saving with ?returnTo goes back there; edit page links back to it; invalid returnTo falls back to the member", async () => {
    selectResults = [
      [{ id: "t1" }],
      [
        { id: "cat1", title: "Truppmann", archived: false },
        { id: "cat2", title: "x", archived: false },
      ],
    ];
    const res = await post("/members/m1/training/t1?returnTo=%2Ftraining%2Ft1", {
      title: "x",
      completedAt: "2020-01-01",
    });
    expect(res.headers.get("location")).toBe("/training/t1");
    selectResults = [
      [{ id: "t1" }],
      [
        { id: "cat1", title: "Truppmann", archived: false },
        { id: "cat2", title: "x", archived: false },
      ],
    ];
    const bad = await post("/members/m1/training/t1?returnTo=https%3A%2F%2Fevil.example", {
      title: "x",
      completedAt: "2020-01-01",
    });
    expect(bad.headers.get("location")).toBe("/members/m1");
    selectResults = [[{ id: "t1", title: "Truppmann", completedAt: "2020-01-01" }]];
    const html = await (
      await trainingRoutes.request("/members/m1/training/t1/edit?returnTo=%2Ftraining%2Ft1")
    ).text();
    expect(html).toContain('href="/training/t1"');
    expect(html).toContain("← Zurück<");
  });
  it("404 when tid belongs to another member (IDOR)", async () => {
    selectResults = [[]];
    expect(
      (await post("/members/m1/training/other", { title: "x", completedAt: "2020-01-01" })).status,
    ).toBe(404);
    selectResults = [[]];
    expect((await post("/members/m1/training/other/delete", {})).status).toBe(404);
    expect(updates).toHaveLength(0);
    expect(deletes).toHaveLength(0);
  });
  it("deletes an owned record", async () => {
    selectResults = [[{ id: "t1" }], []];
    expect((await post("/members/m1/training/t1/delete", {})).status).toBe(200);
    expect(deletes).toHaveLength(1);
  });
});

describe("Anlegen auf eigener Seite", () => {
  const MID = "11111111-1111-4111-8111-111111111111";
  it("creates for the selected member and redirects to the list", async () => {
    selectResults = [
      [{ f: "A", l: "B" }],
      [
        { id: "cat1", title: "Truppmann", archived: false },
        { id: "cat2", title: "x", archived: false },
      ],
    ];
    const res = await post("/training", {
      memberId: MID,
      title: "Truppmann",
      completedAt: "2020-01-01",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/members?view=training");
    expect(inserts[0]).toMatchObject({ memberId: MID, trainingId: "cat1" });
  });
  it("returns to the member when started from the detail page", async () => {
    selectResults = [
      [{ f: "A", l: "B" }],
      [
        { id: "cat1", title: "Truppmann", archived: false },
        { id: "cat2", title: "x", archived: false },
      ],
    ];
    const res = await post("/training", {
      memberId: MID,
      fromMember: "1",
      title: "x",
      completedAt: "2020-01-01",
    });
    expect(res.headers.get("location")).toBe(`/members/${MID}`);
  });
  it("422 without a valid member, nothing written", async () => {
    const res = await post("/training", { memberId: "", title: "x", completedAt: "2020-01-01" });
    expect(res.status).toBe(422);
    expect(inserts).toHaveLength(0);
  });
  it("full page keeps the catalog link", async () => {
    selectResults = [[{ f: "A", l: "B" }]];
    const html = await (await trainingRoutes.request(`/training/new?memberId=${MID}`)).text();
    expect(html).toContain('href="/training/catalog"');
  });
  it("overlay: new/edit return a fragment for htmx, 422 stays a fragment, success sends HX-Redirect", async () => {
    const hx = { "HX-Request": "true" };
    selectResults = [[{ f: "A", l: "B" }]];
    const frag = await (
      await trainingRoutes.request(`/training/new?memberId=${MID}`, { headers: hx })
    ).text();
    expect(frag).toContain("data-overlay-close");
    expect(frag).not.toContain("<html");
    expect(frag).not.toContain('href="/training/catalog"');
    selectResults = [[{ id: "t1", title: "Truppmann", completedAt: "2020-01-01" }]];
    const edit = await trainingRoutes.request("/members/m1/training/t1/edit", { headers: hx });
    expect(edit.status).toBe(200);
    expect(await edit.text()).toContain("hx-post");
    selectResults = [[{ id: "t1" }]];
    const bad = await trainingRoutes.request("/members/m1/training/t1", {
      method: "POST",
      headers: { ...hx, "content-type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "", completedAt: "2020-01-01" }),
    });
    expect(bad.status).toBe(422);
    expect(await bad.text()).toContain("data-overlay-close");
    selectResults = [
      [{ id: "t1" }],
      [
        { id: "cat1", title: "Truppmann", archived: false },
        { id: "cat2", title: "x", archived: false },
      ],
    ];
    const ok = await trainingRoutes.request("/members/m1/training/t1", {
      method: "POST",
      headers: { ...hx, "content-type": "application/x-www-form-urlencoded" },
      body: formBody({ title: "Truppmann", completedAt: "2020-01-01" }),
    });
    expect(ok.status).toBe(204);
    expect(ok.headers.get("HX-Redirect")).toBe("/members/m1");
  });
  it("GET /training/new needs training:write", async () => {
    selectResults = [[{ f: "A", l: "B" }]];
    expect((await trainingRoutes.request(`/training/new?memberId=${MID}`)).status).toBe(200);
    perms = new Set(["training:read"]);
    expect((await trainingRoutes.request("/training/new")).status).toBe(403);
  });
});

describe("GET /training", () => {
  it("lists records with status badge and hides former members by default", async () => {
    selectResults = [
      [
        {
          r: {
            id: "a",
            memberId: "m1",
            title: "Atemschutz",
            completedAt: "2000-01-01",
            expiresAt: "2001-01-01",
            organizer: null,
          },
          firstName: "Max",
          lastName: "Muster",
          exitDate: null,
        },
        {
          r: {
            id: "b",
            memberId: "m2",
            title: "Alt",
            completedAt: "2000-01-01",
            expiresAt: null,
            organizer: null,
          },
          firstName: "Ex",
          lastName: "Mitglied",
          exitDate: "2010-01-01",
        },
      ],
    ];
    const html = await (await listApp.request("/training")).text();
    expect(html).toContain("Muster, Max");
    expect(html).toContain("abgelaufen");
    expect(html).not.toContain("Mitglied, Ex");
  });

  it("renders the search hidden and the filter in the navbar dialog, keeping state in both forms", async () => {
    selectResults = [[]];
    const html = await (await listApp.request("/training?q=Atem&status=expired&former=1")).text();
    expect(html).toContain("data-page-search");
    expect(html).toContain("data-page-filter");
    expect(html).toContain('data-count="2"');
    expect(html).toContain('type="hidden" name="status" value="expired"');
    expect(html).toContain('type="hidden" name="q" value="Atem"');
    expect(html).not.toContain(`class="filter-bar`);
  });

  describe("empty list", () => {
    const row = (id: string, expiresAt: string | null) => ({
      r: {
        id,
        memberId: "m1",
        title: "Atemschutz",
        completedAt: "2000-01-01",
        expiresAt,
        organizer: null,
      },
      firstName: "Max",
      lastName: "Muster",
      exitDate: null,
    });
    const empty = async (qs: string, rows: ReturnType<typeof row>[] = []) => {
      selectResults = [rows];
      const html = await (await listApp.request(`/training${qs}`)).text();
      return {
        html,
        plain: html.includes("Keine Ausbildungen vorhanden"),
        filtered: html.includes("Keine Ausbildungen für die gewählten Filter."),
        note: html.includes(
          "Ausbildungen ohne Ablaufdatum sind in einem Zeitraum nicht enthalten.",
        ),
        // Im HTML steht `&amp;`; für die Auswertung als URL zurück in `&`.
        reset: html
          .match(/href="([^"]*)"[^>]*>\s*Filter zurücksetzen/)?.[1]
          ?.replaceAll("&amp;", "&"),
      };
    };

    it("keeps the short text without any filter", async () => {
      const r = await empty("");
      expect(r.plain).toBe(true);
      expect(r.filtered).toBe(false);
      expect(r.reset).toBeUndefined();
    });

    it("search that matches nothing says so and offers a reset, without the range note", async () => {
      const r = await empty("?q=zzz", [row("a", null)]);
      expect(r.plain).toBe(false);
      expect(r.filtered).toBe(true);
      expect(r.note).toBe(false);
      expect(r.reset).toBeDefined();
    });

    it("status filter that matches nothing says so, without the range note", async () => {
      const r = await empty("?status=expired", [row("a", null)]);
      expect(r.filtered).toBe(true);
      expect(r.note).toBe(false);
    });

    it("an expiry range hides entries without an expiry date and says so", async () => {
      const r = await empty("?range=nextYear", [row("a", null)]);
      expect(r.filtered).toBe(true);
      expect(r.note).toBe(true);
    });

    it("range and status together still show the range note", async () => {
      const r = await empty("?range=nextYear&status=expired", [row("a", null)]);
      expect(r.filtered).toBe(true);
      expect(r.note).toBe(true);
    });

    it("whole period is no filter: an empty list there keeps the short text", async () => {
      const r = await empty("?range=all");
      expect(r.plain).toBe(true);
      expect(r.filtered).toBe(false);
    });

    it("reset clears search, status and range but keeps grouping, page size and former", async () => {
      const r = await empty(
        "?q=zzz&status=expired&range=nextYear&group=title&pageSize=50&former=1",
        [row("a", null)],
      );
      const url = new URL(r.reset ?? "", "http://x");
      expect(url.searchParams.get("group")).toBe("title");
      expect(url.searchParams.get("pageSize")).toBe("50");
      expect(url.searchParams.get("former")).toBe("1");
      expect(url.searchParams.get("range")).toBe("all");
      expect(url.searchParams.has("q")).toBe(false);
      expect(url.searchParams.has("status")).toBe(false);
    });

    it("former alone is no filter and keeps the short text", async () => {
      const r = await empty("?former=1");
      expect(r.plain).toBe(true);
      expect(r.filtered).toBe(false);
    });

    it("grouped views use the same empty state", async () => {
      for (const g of ["title", "member"]) {
        const r = await empty(`?group=${g}&q=zzz`, [row("a", null)]);
        expect(r.filtered).toBe(true);
        expect(r.reset).toBeDefined();
      }
    });
  });

  describe("stat tiles", () => {
    const expiredRow = {
      r: {
        id: "x",
        memberId: "m1",
        title: "Atemschutz",
        completedAt: "2000-01-01",
        expiresAt: "2001-01-01",
        organizer: null,
      },
      firstName: "Max",
      lastName: "Muster",
      exitDate: null,
    };
    const tiles = async (qs: string, rows: (typeof expiredRow)[] = []) => {
      selectResults = [rows];
      const html = await (await listApp.request(`/training${qs}`)).text();
      // Nur das Statistik-Raster, nicht Liste und Pager danach.
      const start = html.indexOf('id="training-stats"');
      const grid = html.slice(start, html.indexOf("data-page-search", start));
      const tile = (status: string) =>
        grid.match(new RegExp(`<a href="([^"]*status=${status}[^"]*)"`))?.[1];
      return {
        grid,
        expired: tile("expired"),
        soon: tile("soon"),
        anchors: grid.match(/<a /g) ?? [],
      };
    };

    // Wie /members: nur klickbar, wenn die Kachel etwas zählt.
    it("tiles at value 0 are not filters", async () => {
      const r = await tiles("");
      expect(r.expired).toBeUndefined();
      expect(r.soon).toBeUndefined();
      expect(r.anchors).toHaveLength(0);
    });

    it("a tile that counts something is a filter, the other one stays plain", async () => {
      const r = await tiles("", [expiredRow]);
      expect(r.expired).toBeDefined();
      expect(r.soon).toBeUndefined();
    });

    it("the selected tile stays clickable at value 0 and lifts the filter", async () => {
      const r = await tiles("?status=expired");
      expect(r.anchors).toHaveLength(1);
      expect(r.grid).toContain('aria-current="true"');
      // Die gewählte Kachel verlinkt ohne Status; die andere zählt 0 und bleibt ohne Link.
      const lift = r.grid.match(/<a href="([^"]*)"[^>]*aria-current="true"/)?.[1] ?? "";
      expect(lift).not.toContain("status=");
      expect(r.soon).toBeUndefined();
    });
  });
});

describe("Detailseite /training/:id", () => {
  const TID = "22222222-2222-4222-8222-222222222222";
  const rec = (expiresAt: string | null, extra = {}) => ({
    r: {
      id: TID,
      memberId: "m1",
      trainingId: "cat1",
      title: "Atemschutz",
      completedAt: "2000-01-01",
      expiresAt,
      organizer: null,
      notes: null,
      ...extra,
    },
    firstName: "Max",
    lastName: "Muster",
  });
  const sib = (expiresAt: string | null) => ({
    id: TID,
    memberId: "m1",
    title: "Atemschutz",
    completedAt: "2000-01-01",
    expiresAt,
  });
  const get = async (path = `/training/${TID}`) => {
    const res = await trainingRoutes.request(path);
    return { res, html: await res.text() };
  };

  it("404 bei unbekannter oder ungültiger ID", async () => {
    selectResults = [[]];
    expect((await get()).res.status).toBe(404);
    expect((await get("/training/nope")).res.status).toBe(404);
  });
  it("zeigt Statusband, Zeitleiste und nur gefüllte Felder", async () => {
    selectResults = [[rec("2001-01-01", { organizer: "FWS" })], [sib("2001-01-01")]];
    const { html } = await get();
    expect(html).toContain('data-status="expired"');
    expect(html).toContain("Abgelaufen");
    expect(html).toContain("<progress");
    expect(html).toContain("FWS");
    expect(html).not.toContain("Notizen");
  });
  it("ohne Ablaufdatum: Unbefristet, keine Zeitleiste", async () => {
    selectResults = [[rec(null)], [sib(null)]];
    const { html } = await get();
    expect(html).toContain('data-status="noExpiry"');
    expect(html).not.toContain("<progress");
  });
  it("Löschen nur mit training:delete", async () => {
    selectResults = [[rec(null)], [sib(null)]];
    expect((await get()).html).toContain(`delete-record-${TID}`);
    perms = new Set(["training:read", "training:write"]);
    selectResults = [[rec(null)], [sib(null)]];
    expect((await get()).html).not.toContain(`delete-record-${TID}`);
  });
  it("POST /training/:id/delete löscht und leitet zurück", async () => {
    selectResults = [[{ id: TID }]];
    const res = await post(`/training/${TID}/delete?returnTo=%2Ftraining%2Fx`, {});
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/training/x");
    expect(deletes).toHaveLength(1);
  });
  it("POST /training/:id/delete: 403 ohne Recht, 404 unbekannt", async () => {
    perms = new Set(["training:read", "training:write"]);
    expect((await post(`/training/${TID}/delete`, {})).status).toBe(403);
    perms = new Set(["training:read", "training:write", "training:delete"]);
    selectResults = [[]];
    expect((await post(`/training/${TID}/delete`, {})).status).toBe(404);
    expect(deletes).toHaveLength(0);
  });
});
