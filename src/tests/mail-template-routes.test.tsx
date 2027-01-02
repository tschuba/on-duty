import { describe, it, expect, vi, beforeEach } from "vitest";
import { formBody } from "./test-utils.js";

process.env.ORG_NAME = "Feuerwehr Test";
process.env.OIDC_APP_URL = "https://portal.test";

let perms = new Set<string>(["events:manage"]);
vi.mock("../middleware/auth.js", () => ({
  requireAuth: () => async (c: any, next: any) => {
    c.set("user", { id: "u1", permissions: perms });
    await next();
  },
}));
vi.mock("../lib/registration.js", async (orig) => ({
  ...(await orig<typeof import("../lib/registration.js")>()),
  countPendingUsers: async () => 0,
}));
const dbAccess = vi.fn();
vi.mock("../db/index.js", () => ({
  db: new Proxy(
    {},
    {
      get: (_t, k) => {
        dbAccess(String(k));
        return () => {
          throw new Error("db used");
        };
      },
    },
  ),
}));

const sys = (
  key: string,
  perm: string,
  body = "Hi {{#recipients}}{{optOutUrl}}{{/recipients}}",
) => ({
  key,
  category: "event",
  audience: "member",
  prefix: "[{{org.name}}]",
  editPermissions: [perm],
  system: { subject: "Sys {{event.title}}", body },
  override: null as any,
});
let templates: any[] = [];
const saveOverride = vi.fn(async () => "ok" as "ok" | "conflict");
const resetOverride = vi.fn(async () => {});
const createCustom = vi.fn(async () => "ok" as "ok" | "conflict");
const saveCustom = vi.fn(async (..._a: unknown[]) => "ok" as "ok" | "conflict");
const deleteCustom = vi.fn(async () => {});
vi.mock("../lib/mail-template-store.js", () => ({
  listTemplates: async () => templates,
  saveOverride,
  resetOverride,
  listTopics: async () => ["mitteilung"],
  keyTaken: async (k: string) => k === "taken",
  createCustom,
  saveCustom,
  deleteCustom,
}));

let failedMails = 0;
vi.mock("../lib/mail-failures.js", async (orig) => ({
  ...(await orig<typeof import("../lib/mail-failures.js")>()),
  countFailedMails: async () => failedMails,
}));

const { mailTemplateRoutes } = await import("../routes/mail-templates.js");
const post = (path: string, f: Record<string, string>) =>
  mailTemplateRoutes.request(path, {
    method: "POST",
    body: formBody(f),
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });

beforeEach(() => {
  vi.clearAllMocks();
  perms = new Set(["events:manage"]);
  failedMails = 0;
  templates = [
    sys("event-created", "events:manage"),
    sys("member-settings-link", "system:admin", "{{settingsUrl}}"),
  ];
});

describe("mail template routes", () => {
  it("lists only editable templates", async () => {
    const html = await (await mailTemplateRoutes.request("/")).text();
    expect(html).toContain("Neuer Termin");
    expect(html).not.toContain("Einstellungs-Link");
  });

  it("empty list with a hint without any editable template; 403 for a foreign template", async () => {
    perms = new Set();
    const list = await mailTemplateRoutes.request("/");
    expect(list.status).toBe(200);
    expect(await list.text()).toContain("keine Mail-Vorlagen");
    perms = new Set(["events:manage"]);
    expect((await mailTemplateRoutes.request("/member-settings-link")).status).toBe(403);
    expect((await post("/member-settings-link/reset", {})).status).toBe(403);
    expect(resetOverride).not.toHaveBeenCalled();
  });

  it("shows the failed-mails action with a count only for mail rights", async () => {
    failedMails = 3;
    expect(await (await mailTemplateRoutes.request("/")).text()).not.toContain('href="/mail/logs"');
    perms = new Set(["mail:send"]);
    const withCount = await (await mailTemplateRoutes.request("/")).text();
    expect(withCount).toContain('href="/mail/logs"');
    expect(withCount).toContain("badge-error badge-xs");
    failedMails = 0;
    const without = await (await mailTemplateRoutes.request("/")).text();
    expect(without).toContain('href="/mail/logs"');
    expect(without).not.toContain("badge-error badge-xs");
  });

  it("system:admin may edit everything; unknown key is 404", async () => {
    perms = new Set(["system:admin"]);
    expect((await mailTemplateRoutes.request("/member-settings-link")).status).toBe(200);
    expect((await mailTemplateRoutes.request("/nope")).status).toBe(404);
  });

  it("rejects unknown variable with line and suggestion, nothing saved", async () => {
    const res = await post("/event-created", {
      subject: "x",
      body: "a\n{{event.titel}} {{#recipients}}{{optOutUrl}}{{/recipients}}",
      updatedAt: "",
    });
    expect(res.status).toBe(422);
    const html = await res.text();
    expect(html).toContain("Zeile 2");
    expect(html).toContain("Meintest du „event.title“");
    expect(saveOverride).not.toHaveBeenCalled();
  });

  it("rejects missing required placeholder", async () => {
    expect((await post("/event-created", { subject: "x", body: "hi", updatedAt: "" })).status).toBe(
      422,
    );
  });

  it("saves valid input and redirects", async () => {
    const res = await post("/event-created", {
      subject: "S",
      body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
      updatedAt: "",
    });
    expect(res.status).toBe(302);
    expect(saveOverride).toHaveBeenCalledWith(
      expect.objectContaining({ key: "event-created" }),
      { subject: "S", body: "{{#recipients}}{{optOutUrl}}{{/recipients}}" },
      "u1",
      "",
    );
  });

  it("shows the conflict message", async () => {
    saveOverride.mockResolvedValueOnce("conflict");
    const res = await post("/event-created", {
      subject: "S",
      body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
      updatedAt: "",
    });
    expect(res.status).toBe(409);
    expect(await res.text()).toContain("Jemand hat diese Vorlage inzwischen geändert");
  });

  it("previews with sample data and shows errors instead", async () => {
    const ok = await (
      await post("/event-created/preview", {
        subject: "{{event.title}}",
        body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
      })
    ).text();
    expect(ok).toContain("Übung Atemschutz");
    const bad = await (
      await post("/event-created/preview", { subject: "{{x}}", body: "y" })
    ).text();
    expect(bad).toContain("alert-error");
  });

  it("preview cases: tabs, condition holds, no real data", async () => {
    const body =
      "{{#event.location}}ORT{{/event.location}}|{{#multiple}}MEHR{{/multiple}}|{{#event.rsvpEnabled}}RSVP{{/event.rsvpEnabled}}{{#recipients}}{{optOutUrl}}{{/recipients}}";
    const html = async (c: string) =>
      await (await post("/event-created/preview", { subject: "S", body, case: c })).text();
    const std = await html("default");
    expect(std).not.toContain("tablist"); // Fälle stehen in der Tab-Zeile des Editors, nicht in der Vorschau
    const page = await (await mailTemplateRoutes.request("/event-created")).text();
    for (const l of [
      "Standard",
      "Ohne Ort",
      "Ohne Anmeldung",
      "Mehrere Mitglieder mit gleicher E-Mail-Adresse",
    ])
      expect(page).toContain(l);
    expect(page).toContain('data-case="multiple"');
    expect(page).toContain('data-tab="entry"'); // Fall-Tabs erst nach Klick auf „Vorschau“ sichtbar (hidden)
    expect(page).toMatch(/class="tab hidden [^"]*"[^>]*data-tab="preview" data-case="default"/);
    expect(std).toContain("ORT|");
    expect(std).toContain("VORSCHAU");
    expect(await html("noLocation")).not.toContain("ORT");
    expect(await html("noRsvp")).not.toContain("RSVP");
    expect(await html("multiple")).toContain("MEHR");
    perms = new Set(["system:admin"]);
    expect(await (await mailTemplateRoutes.request("/member-settings-link")).text()).toContain(
      'aria-label="Vorschau"',
    );
  });

  it("preview renders every case of every template without errors", async () => {
    const { CATALOG, previewVars, renderMail } = await import("../lib/mail-templates.js");
    for (const [key, e] of Object.entries(CATALOG))
      for (const c of e.previewCases) {
        expect(() =>
          renderMail({ prefix: "[{{org.name}}]", subject: "x", body: "y" }, previewVars(key, c.id)),
        ).not.toThrow();
      }
    const cancelled = previewVars("event-cancelled", "default") as any;
    expect(cancelled.event.rsvpEnabled).toBe(false);
  });

  it("conditional placeholder buttons and #ph-data", async () => {
    const { CATALOG, renderMail, validateTemplate, previewVars } = await import(
      "../lib/mail-templates.js"
    );
    const page = await (await mailTemplateRoutes.request("/event-created")).text();
    expect(page).toContain('data-cond="event.location"');
    expect(page).toContain('data-cond="event.rsvpEnabled" data-bool="1"');
    expect(page).not.toContain('data-cond="event.title"');
    expect(page).toContain('data-li="recipients" data-inner="name"');
    expect(page).toContain('data-cond="recipients"');
    for (const n of ["rsvpYesUrl", "rsvpNoUrl", "optOutUrl"])
      expect(page).toContain(`data-li="recipients" data-inner="${n}"`);
    expect(page).toContain("Alle Mitglieder mit gleicher E-Mail-Adresse");
    expect(page).not.toContain('data-ph="recipient.');
    expect(page).not.toContain('data-ph="recipients[]');
    const data = JSON.parse(page.match(/<script id="ph-data"[^>]*>(.*?)<\/script>/s)![1]);
    expect(data.map((d: any) => d.name)).toEqual(Object.keys(CATALOG["event-created"].vars));
    expect(data.find((d: any) => d.name === "recipients[].optOutUrl").required).toBe(true);
    for (const e of Object.values(CATALOG))
      for (const v of Object.values(e.vars)) expect(v.desc.length).toBeGreaterThan(0);
    const body =
      "a\n{{#event.location}}\nOrt {{event.location}}\n{{/event.location}}\nb {{#recipients}}{{optOutUrl}}{{/recipients}}";
    expect(validateTemplate("event-created", { subject: "s", body })).toEqual([]);
    const row = { prefix: "", subject: "s", body };
    expect(renderMail(row, previewVars("event-created", "default")).text).toMatch(/a\nOrt .+\nb /);
    expect(renderMail(row, previewVars("event-created", "noLocation")).text).toMatch(/^a\nb /);
  });

  it("staff templates offer no recipient.* or you", async () => {
    const { CATALOG } = await import("../lib/mail-templates.js");
    const staff = Object.values(CATALOG).filter((e) => e.audience === "staff");
    expect(staff.length).toBeGreaterThan(0);
    for (const e of staff)
      for (const k of Object.keys(e.vars))
        expect(k.startsWith("recipient.") || k === "you").toBe(false);
  });

  it("preview errors carry line and missing required placeholders", async () => {
    const html = await (
      await post("/event-created/preview", { subject: "S", body: "a\n{{x}}" })
    ).text();
    expect(html).toContain('data-line="2"');
    expect(html).toContain('data-missing="optOutUrl"');
  });

  it("editor GET and 422 render the checklist; free templates include opt-out unless urgent", async () => {
    const page = await (await mailTemplateRoutes.request("/event-created")).text();
    expect(page).not.toContain('id="req-btn"'); // Fixture vollständig: kein Button
    const bad = await post("/event-created", { subject: "x", body: "hi", updatedAt: "" });
    expect(bad.status).toBe(422);
    const badHtml = await bad.text();
    expect(badHtml).toContain('id="req-btn"');
    expect(badHtml).toContain('data-missing="1"');
  });

  it("part=checklist returns only the checklist fragment", async () => {
    let html = await (
      await post("/event-created/preview", { subject: "S", body: "x", part: "checklist" })
    ).text();
    expect(html).toContain('id="req-wrap"');
    expect(html).toContain("fehlt");
    expect(html).not.toContain("alert-error");
    html = await (
      await post("/event-created/preview", {
        subject: "S",
        body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
        part: "checklist",
      })
    ).text();
    expect(html).toContain("vollständig");
    expect(html).not.toContain("req-btn");
  });

  it("preview never touches the db and subject equals the send subject", async () => {
    const { CATALOG, previewVars, renderMail } = await import("../lib/mail-templates.js");
    const row = { prefix: "[{{org.name}}]", subject: "{{event.title}}", body: "x" };
    const res = await post("/event-created/preview", {
      subject: row.subject,
      body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
    });
    expect(res.status).toBe(200); // db ist {}: jeder Zugriff würfe
    expect(await res.text()).toContain(
      renderMail(row, previewVars("event-created", "default")).subject,
    );
    for (const e of Object.values(CATALOG))
      for (const r of e.required) expect(r.label.length).toBeGreaterThan(0);
  });

  it("preview saves nothing, needs edit permission, subject equals send subject", async () => {
    const res = await post("/event-created/preview", {
      subject: "Hallo {{event.title}}",
      body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
    });
    expect(res.status).toBe(200);
    expect(saveOverride).not.toHaveBeenCalled();
    expect(resetOverride).not.toHaveBeenCalled();
    const { renderMail, previewVars } = await import("../lib/mail-templates.js");
    const { subject } = renderMail(
      { prefix: "[{{org.name}}]", subject: "Hallo {{event.title}}", body: "x" },
      previewVars("event-created"),
    );
    expect(await res.text()).toContain(subject.replace(/&/g, "&amp;"));
    expect(
      (await post("/member-settings-link/preview", { subject: "S", body: "{{settingsUrl}}" }))
        .status,
    ).toBe(403);
  });

  it("preview reads no domain data (no db access)", async () => {
    const { CATALOG, previewVars } = await import("../lib/mail-templates.js");
    dbAccess.mockClear();
    for (const [key, e] of Object.entries(CATALOG))
      for (const c of e.previewCases) previewVars(key, c.id);
    expect(
      (
        await post("/event-created/preview", {
          subject: "S",
          body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
          case: "multiple",
        })
      ).status,
    ).toBe(200);
    expect(dbAccess).not.toHaveBeenCalled();
  });

  it("back link follows ?returnTo only for internal paths", async () => {
    const back = async (q: string) =>
      await (await mailTemplateRoutes.request(`/event-created${q}`)).text();
    expect(await back("?returnTo=/events")).toContain('href="/events"');
    expect(await back("?returnTo=//evil.example")).toContain('href="/mail/templates"');
    expect(await back("?returnTo=https://evil.example")).toContain('href="/mail/templates"');
    const res = await post("/event-created?returnTo=/events", {
      subject: "S",
      body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
      updatedAt: "",
    });
    expect(res.headers.get("location")).toBe("/mail/templates/event-created?returnTo=%2Fevents");
  });

  it("reset deletes the override", async () => {
    expect((await post("/event-created/reset", {})).status).toBe(302);
    expect(resetOverride).toHaveBeenCalledWith("event-created");
  });
});

describe("custom template routes", () => {
  it("checklist for free templates: opt-out unless urgent", async () => {
    perms = new Set(["mail:templates", "system:admin"]);
    const chk = async (o: Record<string, string>) =>
      (await post("/new/preview", { subject: "S", body: "x", part: "checklist", ...o })).text();
    expect(await chk({})).toContain("Abmelde-Link");
    expect(await chk({ urgent: "1" })).not.toContain("req-btn");
  });
  it("/new is not swallowed by /:key; 403 without mail:templates", async () => {
    expect((await mailTemplateRoutes.request("/new")).status).toBe(403);
    perms = new Set(["mail:templates"]);
    const res = await mailTemplateRoutes.request("/new");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('name="key"');
    const ok = {
      name: "Plan",
      key: "plan",
      topic: "t",
      audience: "member",
      subject: "s",
      body: "{{ort}} {{unsubscribeUrl}}",
    };
    const bad = (o: Record<string, string>) =>
      post("/new", { ...ok, editPermissions: "mail:templates", ...o });
    expect((await bad({ key: "taken" })).status).toBe(422);
    expect((await bad({ editPermissions: "system:admin" })).status).toBe(422); // fremdes Recht
    expect((await bad({ body: "{{a.b}}" })).status).toBe(422);
    expect(createCustom).not.toHaveBeenCalled();
    expect((await bad({})).status).toBe(302);
    expect(createCustom).toHaveBeenCalled();
    expect(
      (
        await post("/new", {
          name: "",
          key: "x",
          topic: "t",
          audience: "member",
          subject: "s",
          body: "b",
          editPermissions: "system:admin",
        })
      ).status,
    ).toBe(422);
  });

  const cust = (o: Record<string, unknown> = {}) => ({
    key: "plan",
    category: "custom",
    audience: "member",
    prefix: "[Alt]",
    editPermissions: ["mail:templates"],
    system: { subject: "s", body: "{{ort}}" },
    override: null,
    custom: {
      topic: "uebung",
      meta: { name: "Plan", fields: [{ name: "ort" }] },
      extraHeaders: JSON.stringify({ "X-Foo": "bar" }),
      updatedAt: new Date("2026-01-02T03:04:05Z"),
    },
    ...o,
  });
  const edit = {
    name: "Plan",
    subject: "s",
    body: "{{ort}} {{unsubscribeUrl}}",
    updatedAt: "2026-01-02T03:04:05.000Z",
  };

  it("quick preview renders the current text with sample data; needs edit or send right", async () => {
    perms = new Set(["events:manage"]);
    const ok = await mailTemplateRoutes.request("/event-created/quick");
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("Sys Übung Atemschutz");
    expect((await mailTemplateRoutes.request("/member-settings-link/quick")).status).toBe(403);
    expect((await mailTemplateRoutes.request("/nope/quick")).status).toBe(404);
  });

  it("send preview uses the entered values and marks empty fields; send right required", async () => {
    templates = [cust({ editPermissions: ["x"] })];
    perms = new Set(["mail:send"]);
    const html = await (await post("/plan/send/preview", { f_ort: "Halle" })).text();
    expect(html).toContain("Halle");
    expect(await (await post("/plan/send/preview", { f_ort: "" })).text()).toContain("{{ort}}");
    perms = new Set(["mail:templates"]);
    expect((await post("/plan/send/preview", { f_ort: "x" })).status).toBe(403);
    expect((await mailTemplateRoutes.request("/plan/quick")).status).toBe(403);
  });

  it("lists custom templates in their own group, before the system ones", async () => {
    perms = new Set(["mail:templates"]);
    templates = [cust(), sys("event-created", "mail:templates")];
    const html = await (await mailTemplateRoutes.request("/")).text();
    expect(html).toContain("Eigene Vorlagen");
    expect(html.indexOf("Eigene Vorlagen")).toBeLessThan(html.indexOf("Neuer Termin"));
  });

  it("delete: 403 without edit permission, 404 for system templates, removes custom ones", async () => {
    templates = [cust()];
    perms = new Set(["events:manage"]);
    expect((await post("/plan/delete", {})).status).toBe(403);
    perms = new Set(["mail:templates"]);
    templates = [sys("event-created", "mail:templates")];
    expect((await post("/event-created/delete", {})).status).toBe(404);
    expect(deleteCustom).not.toHaveBeenCalled();
    templates = [cust()];
    expect((await post("/plan/delete", {})).status).toBe(302);
    expect(deleteCustom).toHaveBeenCalledWith("plan");
  });

  it("save: 409 on concurrent edit, 422 on invalid body, key/topic/audience/perms stay fixed", async () => {
    perms = new Set(["mail:templates"]);
    templates = [cust()];
    saveCustom.mockResolvedValueOnce("conflict");
    expect((await post("/plan", edit)).status).toBe(409);
    expect((await post("/plan", { ...edit, body: "{{a.b}}" })).status).toBe(422);
    saveCustom.mockClear();
    const res = await post("/plan", {
      ...edit,
      key: "other",
      topic: "x",
      audience: "staff",
      editPermissions: "system:admin",
    });
    expect(res.status).toBe(302);
    expect(saveCustom).toHaveBeenCalledWith(
      "plan",
      expect.objectContaining({
        topic: "uebung",
        audience: "member",
        editPermissions: ["mail:templates"],
      }),
      "u1",
      edit.updatedAt,
    );
  });

  it("saves the description in meta", async () => {
    perms = new Set(["mail:templates"]);
    templates = [cust()];
    saveCustom.mockClear();
    expect((await post("/plan", { ...edit, description: " Kurz " })).status).toBe(302);
    expect(saveCustom.mock.calls[0][1]).toEqual(
      expect.objectContaining({ meta: expect.objectContaining({ description: "Kurz" }) }),
    );
  });

  it("key/topic/audience/perms fields only on custom templates; prefix is part of the subject, key only when new", async () => {
    perms = new Set(["mail:templates"]);
    templates = [cust(), sys("event-created", "mail:templates")];
    const custom = await (await mailTemplateRoutes.request("/plan")).text();
    expect(custom).not.toContain('name="prefix"');
    expect(custom).not.toContain('name="key"'); // nur beim Anlegen
    const system = await (await mailTemplateRoutes.request("/event-created")).text();
    expect(system).not.toContain('name="prefix"');
    expect(system).not.toContain('name="hn"');
  });

  it("header rows roundtrip: saved, shown again, reserved ones rejected", async () => {
    perms = new Set(["mail:templates"]);
    templates = [cust()];
    saveCustom.mockClear();
    expect((await post("/plan", { ...edit, hn: "X-Foo", hv: "bar" })).status).toBe(302);
    expect(saveCustom.mock.calls[0][1]).toEqual(
      expect.objectContaining({ extraHeaders: { "X-Foo": "bar" } }),
    );
    const page = await (await mailTemplateRoutes.request("/plan")).text();
    expect(page).toContain('name="hn"');
    expect(page).toMatch(/name="hn"[^>]*value="X-Foo"/);
    expect(page).toMatch(/name="hv"[^>]*value="bar"/);
    const bad = await post("/plan", { ...edit, hn: "X-On-Duty-Id", hv: "1" });
    expect(bad.status).toBe(422);
    expect(await bad.text()).toContain("ist reserviert");
  });

  it("new: audience radios are required, permission picker lists only own permissions", async () => {
    perms = new Set(["mail:templates"]);
    const html = await (await mailTemplateRoutes.request("/new")).text();
    for (const a of ["member", "staff", "applicant"])
      expect(html).toMatch(
        new RegExp(
          `type="radio"[^>]*name="audience"[^>]*value="${a}"|name="audience"[^>]*value="${a}"`,
        ),
      );
    expect(html).toMatch(/name="audience"[^>]*required|required[^>]*name="audience"/);
    expect(html).not.toContain("Systemverwaltung");
  });
});
