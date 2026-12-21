import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

process.env.ORG_NAME = "Feuerwehr Test";
process.env.OIDC_APP_URL = "https://portal.test";

let rows: any[] = [];
const select = vi.fn(() => ({ from: () => ({ where: () => Promise.resolve(rows) }) }));
vi.mock("../db/index.js", () => ({ db: { select } }));

const { CATALOG, buildVars, validateTemplate, renderMail, resolveTemplate, catalogDocs } =
  await import("../lib/mail-templates.js");

// Standardtexte direkt aus der Seed-Migration.
const sql = [
  "0081_mail_templates_seed",
  "0083_member_settings_link_template",
  "0084_event_info_mail_template",
  "0086_existing_mail_templates",
  "0112_account_conflict_mail",
  "0117_pending_digest_template",
]
  .map((f) => readFileSync(`drizzle/${f}.sql`, "utf8"))
  .join("\n");
const seeded = [
  ...sql.matchAll(/\('([\w-]+)', 'de', 'system'.*?\$s\$(.*?)\$s\$, \$b\$(.*?)\$b\$/gs),
].map((m) => ({ key: m[1], subject: m[2], body: m[3] }));

const record = {
  event: {
    id: "e1",
    title: "Übung",
    startsAt: new Date("2026-04-12T16:00:00Z"),
    endsAt: new Date("2026-04-12T18:00:00Z"),
    allDay: false,
    location: "Gerätehaus",
    rsvpEnabled: true,
    rsvpDeadline: null,
    maxParticipants: 20,
  },
};
const anna = {
  firstName: "Anna",
  lastName: "A",
  email: "a@x.de",
  optOutUrl: "https://o/1",
  rsvpYesUrl: "https://y/1",
  rsvpNoUrl: "https://n/1",
};
const ben = { ...anna, firstName: "Ben", optOutUrl: "https://o/2" };

describe("mail templates", () => {
  it("catalog and seeded system rows match", () => {
    expect(seeded.map((s) => s.key).sort()).toEqual(Object.keys(CATALOG).sort());
  });

  const EXISTING = [
    "application-submitted",
    "application-approved",
    "application-rejected",
    "lend-notify",
    "lend-submitted",
    "lend-approved",
    "lend-rejected",
    "registration-pending",
    "account-conflict",
  ];
  const simple = {
    applicantName: "Anna B",
    rejoin: true,
    itemName: "Zelt",
    requestUrl: "https://portal.test/r/1",
    statusUrl: "https://portal.test/s/1",
    userName: "Anna B",
    userEmail: "a@x.de",
    conflictText: "Konflikt",
  };
  it.each(seeded.filter((s) => EXISTING.includes(s.key)))(
    "renders existing mail $key",
    ({ key, subject, body }) => {
      expect(validateTemplate(key, { prefix: "[{{org.name}}]", subject, body })).toEqual([]);
      const vars = buildVars(key, simple, [anna]);
      const out = renderMail({ prefix: "[{{org.name}}]", subject, body }, vars);
      expect(out.subject).toMatch(/^\[Feuerwehr Test\] \S/);
      expect(out.text).not.toMatch(/\{\{|undefined/);
      expect(out).toMatchSnapshot();
      if (CATALOG[key].audience === "applicant") expect(out.text).toContain("Hallo Anna,");
      else expect(out.text).not.toContain("Hallo");
      // jede Variable aus dem Builder steht mit source im Katalog
      const flat = (o: any, pre = ""): string[] =>
        Object.entries(o).flatMap(([k, v]) =>
          v && typeof v === "object" ? flat(v, `${pre}${k}.`) : [`${pre}${k}`],
        );
      for (const v of flat(CATALOG[key].build(simple, [anna])))
        expect(CATALOG[key].vars[v]?.source).toBeTruthy();
    },
  );

  it("application-approved rejoin variant", () => {
    const subject = "";
    const body = readFileSync("drizzle/0089_application_approved_wording.sql", "utf8").match(
      /\$b\$(.*?)\$b\$/s,
    )![1];
    const text = (rejoin: boolean) =>
      renderMail(
        { prefix: "", subject, body },
        buildVars("application-approved", { rejoin }, [anna]),
      ).text;
    expect(text(true)).toContain("wieder dabei");
    expect(text(false)).not.toContain("wieder dabei");
  });

  it("renders pending-digest without personal data and with the unsubscribe link", () => {
    const row = seeded.find((s) => s.key === "pending-digest")!;
    expect(validateTemplate("pending-digest", { prefix: "[{{org.name}}]", ...row })).toEqual([]);
    const out = renderMail(
      { prefix: "[{{org.name}}]", subject: row.subject, body: row.body },
      buildVars(
        "pending-digest",
        {
          totalText: "3 offene Punkte",
          sections: "Termine: 3 Termine ohne Zusage/Absage",
          orgNotice: "",
          accountUrl: "https://portal.test/account",
          unsubscribeUrl: "https://portal.test/link/x",
        },
        [anna],
      ),
    );
    expect(out.subject).toBe("[Feuerwehr Test] 3 offene Punkte");
    expect(out.text).toContain("Termine: 3 Termine ohne Zusage/Absage");
    expect(out.text).toContain("https://portal.test/link/x");
    expect(out.text).not.toMatch(/\{\{|undefined/);
  });

  it.each(seeded.filter((s) => !EXISTING.includes(s.key) && s.key !== "pending-digest"))(
    "renders $key from its seeded text",
    ({ key, subject, body }) => {
      expect(validateTemplate(key, { prefix: "[{{org.name}}]", subject, body })).toEqual([]);
      const out = renderMail(
        { prefix: "[{{org.name}}]", subject, body },
        buildVars(key, { ...record, changes: "Ort: A → B" }, [anna, ben]),
      );
      if (key === "member-settings-link") return;
      expect(out.subject).toMatch(/^\[Feuerwehr Test\] /);
      expect(out.text).not.toMatch(/\{\{|undefined/);
      expect(out.text).toContain("https://o/2");
      expect(out.text).toContain(
        key === "event-cancelled" || key === "event-mail-info"
          ? "Keine Termin-Mails"
          : "https://y/1",
      );
      if (key === "event-cancelled" || key === "event-mail-info")
        expect(out.text).not.toContain("https://y/1");
    },
  );

  it("event-mail-info requires optOutUrl in recipients", () => {
    expect(validateTemplate("event-mail-info", { subject: "x", body: "hi" })[0]).toMatch(
      /Pflichtplatzhalter/,
    );
  });

  it("member-settings-link renders and requires settingsUrl", () => {
    const { subject, body } = seeded.find((s) => s.key === "member-settings-link")!;
    const out = renderMail(
      { prefix: "[{{org.name}}]", subject, body },
      buildVars("member-settings-link", { settingsUrl: "https://s/1", validMinutes: 30 }, []),
    );
    expect(out.subject).toBe("[Feuerwehr Test] Deine Einstellungen bei Feuerwehr Test");
    expect(out.text).toContain("https://s/1");
    expect(out.text).not.toMatch(/\{\{|undefined/);
    expect(validateTemplate("member-settings-link", { subject: "x", body: "hi" })[0]).toMatch(
      /Pflichtplatzhalter/,
    );
  });

  it("validation: unknown variable, missing or misplaced required placeholder, partial", () => {
    const k = "event-created";
    expect(
      validateTemplate(k, {
        subject: "{{nope}}",
        body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
      })[0],
    ).toMatch(/unbekannte Variable/);
    expect(validateTemplate(k, { subject: "x", body: "hi" })[0]).toMatch(/Pflichtplatzhalter/);
    expect(validateTemplate(k, { subject: "x", body: "{{optOutUrl}}" }).join()).toMatch(
      /Pflichtplatzhalter/,
    );
    expect(
      validateTemplate(k, {
        subject: "x",
        body: "{{#recipients}}{{optOutUrl}}{{/recipients}}{{> p}}",
      }).join(),
    ).toMatch(/Partials/);
    expect(validateTemplate(k, { subject: "{{", body: "x" }).length).toBeGreaterThan(0);
    expect(
      validateTemplate("custom-x", { subject: "{{anything}}", body: "{{unsubscribeUrl}}" }),
    ).toEqual([]);
    expect(validateTemplate("custom-x", { subject: "{{anything}}", body: "x" }).join()).toMatch(
      /Abmelde-Link/,
    );
    expect(
      validateTemplate("custom-x", { subject: "{{anything}}", body: "x", urgent: true }),
    ).toEqual([]);
  });

  it("errors carry the line and a typo suggestion", () => {
    const errs = validateTemplate("event-created", {
      subject: "x",
      body: "a\nb\n{{event.titel}}{{#recipients}}{{optOutUrl}}{{/recipients}}",
    });
    expect(errs[0]).toBe(
      "body: Zeile 3: unbekannte Variable „event.titel“. Meintest du „event.title“?",
    );
    expect(
      validateTemplate("event-created", { subject: "x", body: "a\n{{#recipients}}" })[0],
    ).toMatch(/Zeile 2/);
  });

  it("catalog entries have plain-text names and required labels", () => {
    for (const e of Object.values(CATALOG)) {
      expect(e.name).toBeTruthy();
      expect(e.description).toBeTruthy();
      for (const r of e.required) expect(r.label).toBeTruthy();
    }
    expect(validateTemplate("event-created", { subject: "x", body: "a\n{{#recipients}}" })[0]).toBe(
      "body: Zeile 2: Block „recipients“ ist nicht geschlossen",
    );
  });

  it("no HTML escaping, newlines removed from subject", () => {
    const out = renderMail(
      { prefix: "", subject: "{{event.title}}", body: "{{event.title}}" },
      { event: { title: "A & <B>\nX" } },
    );
    expect(out.text).toBe("A & <B>\nX");
    expect(out.subject).toBe("A & <B> X");
  });

  describe("resolveTemplate", () => {
    const sys = {
      locale: "de",
      variant: "system",
      category: "event",
      audience: "member",
      topic: "events",
      prefix: "[{{org.name}}]",
      headersMode: "fixed",
      extraHeaders: null,
      ...seeded[0],
    };
    const ov = (o: object) => ({
      key: "event-created",
      locale: "de",
      variant: "override",
      subject: "S",
      body: "{{#recipients}}{{optOutUrl}}{{/recipients}}",
      ...o,
    });
    beforeEach(() => select.mockClear());

    it("prefers a valid override", async () => {
      rows = [sys, ov({})];
      expect((await resolveTemplate("event-created"))?.subject).toBe("S");
    });
    it("falls back to system on invalid override", async () => {
      rows = [sys, ov({ body: "no opt out" })];
      expect((await resolveTemplate("event-created"))?.subject).toBe(sys.subject);
    });
    it("returns null if system row is invalid or missing", async () => {
      rows = [{ ...sys, body: "broken" }];
      expect(await resolveTemplate("event-created")).toBeNull();
      rows = [];
      expect(await resolveTemplate("event-created")).toBeNull();
    });
  });

  it("docs/mail-variables.md is up to date (run pnpm mail:docs)", () => {
    expect(readFileSync("docs/mail-variables.md", "utf8")).toBe(catalogDocs());
  });
});

describe("requiredStatus", () => {
  it("tracks ok, missing, incomplete, custom and urgent", async () => {
    const { requiredStatus } = await import("../lib/mail-templates.js");
    const st = (body: string, key = "event-created", urgent = false) =>
      requiredStatus(key, { subject: "S", body, urgent });
    expect(st("x").items.map((i) => i.ok)).toEqual([false]);
    expect(st("{{#recipients}}{{optOutUrl}}{{/recipients}}").items.every((i) => i.ok)).toBe(true);
    expect(st("{{optOutUrl}}").items[0].ok).toBe(false);
    expect(st("{{#recipients}}").incomplete).toBe(true);
    expect(st("x", "").items[0].label).toBe("Abmelde-Link");
    expect(st("x", "", true).items).toEqual([]);
    for (const k of Object.keys(CATALOG)) {
      const s = st("x", k);
      expect(s.items.every((i) => i.ok)).toBe(
        !validateTemplate(k, { subject: "S", body: "x" }).some((e) =>
          e.startsWith("Pflichtplatzhalter"),
        ),
      );
    }
  });
});
