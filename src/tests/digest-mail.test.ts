import { describe, it, expect, vi, beforeEach } from "vitest";

process.env.BETTER_AUTH_SECRET = "test-secret";
process.env.OIDC_APP_URL = "https://portal.test";
process.env.ORG_NAME = "Test";

const sendMail = vi.fn(async (..._a: unknown[]) => ({ sent: true }));
const insert = vi.fn();
let personRows: any[] = [{ id: "p1" }];
vi.mock("../lib/mail.js", () => ({
  sendMail: (...a: unknown[]) => sendMail(...a),
  isSmtpConfigured: () => true,
}));
vi.mock("../lib/mail-templates.js", async (orig) => ({
  ...(await orig<object>()),
  resolveTemplate: async () => ({
    key: "pending-digest",
    locale: "de",
    category: "account",
    audience: "member",
    topic: null,
    prefix: "",
    subject: "x",
    body: "x",
    headersMode: "fixed",
    extraHeaders: null,
  }),
}));
vi.mock("../db/index.js", () => {
  const c: any = { from: () => c, where: () => c, limit: () => Promise.resolve(personRows) };
  return { db: { select: () => c, insert: () => ({ values: (v: unknown) => insert(v) }) } };
});

const { renderSections, sendDigestMail, digestTotalText } = await import("../lib/digest-mail.js");
const { verifyLinkToken } = await import("../lib/links.js");

const digest = {
  sections: [
    {
      key: "events",
      label: "Termine",
      href: "/events",
      count: 7,
      parts: ["7 Termine ohne Zusage/Absage"],
      items: ["Übung (01.05.2026)"],
      more: 6,
      fresh: 0,
    },
  ],
  total: 7,
  orgIncomplete: true,
  hasNew: false,
};
const user = { id: "u1", name: "Anna", email: "anna@x.de" };

beforeEach(() => {
  sendMail.mockClear();
  insert.mockClear();
  personRows = [{ id: "p1" }];
});

describe("digest mail", () => {
  it("renders sections with items, 'und N weitere' and link", () => {
    const text = renderSections(digest);
    expect(text).toContain("Termine: 7 Termine ohne Zusage/Absage");
    expect(text).toContain("- Übung (01.05.2026)");
    expect(text).toContain("… und 6 weitere");
    expect(text).toContain("https://portal.test/events");
  });
  it("omits 'weitere' for sections without items", () => {
    const text = renderSections({
      ...digest,
      sections: [{ ...digest.sections[0], items: [], more: 0 }],
    });
    expect(text).not.toContain("weitere");
  });
  it("pluralizes the subject", () => {
    expect(digestTotalText(1)).toBe("1 offener Punkt");
    expect(digestTotalText(3)).toBe("3 offene Punkte");
  });
  it("sends with List-Unsubscribe and a user-bound token, logs without content", async () => {
    expect(await sendDigestMail(user, digest)).toBe(true);
    const opts: any = sendMail.mock.calls[0][0];
    expect(opts.to).toBe("anna@x.de");
    const url = /<(https:\/\/portal\.test\/link\/[^>]+)>/.exec(
      opts.headers["List-Unsubscribe"],
    )![1];
    expect(verifyLinkToken(url.split("/link/")[1])).toMatchObject({ p: "digest.optout", m: "u1" });
    expect(opts.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(insert).toHaveBeenCalledWith({
      personId: "p1",
      template: "pending-digest",
      status: "sent",
    });
  });
  it("sends without a log row when the user has no person", async () => {
    personRows = [];
    expect(await sendDigestMail(user, digest)).toBe(true);
    expect(insert).not.toHaveBeenCalled();
  });
  it("logs failed sends", async () => {
    sendMail.mockResolvedValueOnce({ sent: false });
    expect(await sendDigestMail(user, digest)).toBe(false);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ status: "failed" }));
  });
});
