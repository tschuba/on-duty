import { describe, it, expect, vi, beforeEach } from "vitest";

// select() results are consumed in call order; update() payloads are recorded.
let selects: unknown[][] = [];
const updates: Record<string, unknown>[] = [];
let updateError: Error | null = null;
const sendMail = vi.fn(async (_opts: unknown) => ({ sent: true }));

vi.mock("../db/index.js", () => {
  const select = () => {
    const c: any = {
      from: () => c,
      innerJoin: () => c,
      where: () => c,
      then: (r: any, j: any) => Promise.resolve(selects.shift() ?? []).then(r, j),
    };
    return c;
  };
  return {
    db: {
      select,
      update: () => ({
        set: (v: Record<string, unknown>) => ({
          where: () => {
            if (updateError && "email" in v) return Promise.reject(updateError);
            updates.push(v);
            return Promise.resolve();
          },
        }),
      }),
    },
  };
});
vi.mock("../lib/mail.js", () => ({ sendMail }));
vi.mock("../lib/registration.js", () => ({ adminRecipients: async () => ["admin@x.de"] }));

const { syncEmail, hasOtherIdentity, emailClaims, syncEmailFromLogin } = await import(
  "../lib/account-sync.js"
);

const row = (over: Record<string, unknown> = {}) => ({
  id: "u1",
  name: "Anna",
  email: "alt@x.de",
  pendingEmail: null,
  ...over,
});

beforeEach(() => {
  selects = [];
  updates.length = 0;
  updateError = null;
  sendMail.mockClear();
});

describe("syncEmail", () => {
  it("ignores unknown provider identities and empty addresses", async () => {
    selects = [[]];
    expect(await syncEmail("z1", "neu@x.de", true)).toBe("unchanged");
    expect(await syncEmail("z1", "  ", true)).toBe("unchanged");
    expect(updates).toEqual([]);
  });

  it("does nothing when the address matches case-insensitively", async () => {
    selects = [[row()]];
    expect(await syncEmail("z1", "ALT@x.de", true)).toBe("unchanged");
    expect(updates).toEqual([]);
  });

  it("clears a stale pending address when it matches again", async () => {
    selects = [[row({ pendingEmail: "neu@x.de" })]];
    expect(await syncEmail("z1", "alt@x.de", true)).toBe("unchanged");
    expect(updates).toEqual([{ pendingEmail: null }]);
  });

  it("only remembers an unverified address", async () => {
    selects = [[row()]];
    expect(await syncEmail("z1", "Neu@x.de", false)).toBe("pending");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ pendingEmail: "neu@x.de" });
    expect(updates[0]).not.toHaveProperty("email");
  });

  it("does not rewrite an already remembered pending address", async () => {
    selects = [[row({ pendingEmail: "neu@x.de" })]];
    expect(await syncEmail("z1", "neu@x.de", false)).toBe("pending");
    expect(updates).toEqual([]);
  });

  it("takes over a verified, free address", async () => {
    selects = [[row({ pendingEmail: "neu@x.de" })], []];
    expect(await syncEmail("z1", "neu@x.de", true)).toBe("updated");
    expect(updates[0]).toMatchObject({ email: "neu@x.de", pendingEmail: null });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("keeps the old address and mails the admins on a conflict", async () => {
    selects = [[row()], [{ id: "u2" }]];
    expect(await syncEmail("z1", "neu@x.de", true)).toBe("conflict");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ pendingEmail: "neu@x.de" });
    expect(updates[0]).not.toHaveProperty("email");
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ key: "account-conflict", to: "admin@x.de" });
  });

  it("does not mail again for an already reported conflict", async () => {
    selects = [[row({ pendingEmail: "neu@x.de" })], [{ id: "u2" }]];
    expect(await syncEmail("z1", "neu@x.de", true)).toBe("conflict");
    expect(updates).toEqual([]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("treats a unique-constraint failure as a conflict", async () => {
    selects = [[row()], []];
    updateError = new Error("duplicate key");
    expect(await syncEmail("z1", "neu@x.de", true)).toBe("conflict");
    expect(sendMail).toHaveBeenCalledTimes(1);
  });
});

describe("hasOtherIdentity", () => {
  it("is true when another provider identity is already linked", async () => {
    selects = [[{ id: "a1" }]];
    expect(await hasOtherIdentity("u1", "z2")).toBe(true);
  });
  it("is false for a first or the same identity", async () => {
    selects = [[]];
    expect(await hasOtherIdentity("u1", "z1")).toBe(false);
  });
});

const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

describe("emailClaims", () => {
  it("reads email and the verified flag from the ID token", () => {
    expect(emailClaims(jwt({ email: "a@x.de", email_verified: true }))).toEqual({
      email: "a@x.de",
      verified: true,
    });
    expect(emailClaims(jwt({ email: "a@x.de", email_verified: "true" }))?.verified).toBe(true);
    expect(emailClaims(jwt({ email: "a@x.de" }))?.verified).toBe(false);
  });
  it("returns null for missing, malformed or address-less tokens", () => {
    expect(emailClaims(null)).toBeNull();
    expect(emailClaims("garbage")).toBeNull();
    expect(emailClaims(jwt({ sub: "z1" }))).toBeNull();
  });
});

describe("syncEmailFromLogin", () => {
  it("ignores other providers and tokens without an address", async () => {
    await syncEmailFromLogin({ providerId: "credential", accountId: "admin", idToken: null });
    await syncEmailFromLogin({ providerId: "oidc", accountId: "z1", idToken: "x" });
    expect(updates).toEqual([]);
  });
  it("applies the address of a linked account and never throws", async () => {
    selects = [[row()], []];
    await syncEmailFromLogin({
      providerId: "oidc",
      accountId: "z1",
      idToken: jwt({ email: "neu@x.de", email_verified: true }),
    });
    expect(updates[0]).toMatchObject({ email: "neu@x.de" });
    selects = [];
    updateError = new Error("boom");
    selects = [[row()], []];
    await expect(
      syncEmailFromLogin({
        providerId: "oidc",
        accountId: "z1",
        idToken: jwt({ email: "neu2@x.de", email_verified: true }),
      }),
    ).resolves.toBeUndefined();
  });
});
