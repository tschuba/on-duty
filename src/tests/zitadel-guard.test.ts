import { describe, it, expect, vi, beforeEach } from "vitest";

let selects: unknown[][] = [];
vi.mock("../db/index.js", () => {
  const select = () => {
    const c: any = {
      from: () => c,
      where: () => c,
      then: (r: any, j: any) => Promise.resolve(selects.shift() ?? []).then(r, j),
    };
    return c;
  };
  return { db: { select } };
});
vi.mock("../lib/account-sync.js", () => ({ OIDC_PROVIDER_ID: "oidc" }));

const { checkEmailChange, extractEmailChange, EMAIL_TAKEN_MESSAGE } = await import(
  "../lib/zitadel-guard.js"
);

const setEmail = (email: string, userId = "Z1") => ({
  fullMethod: "/zitadel.user.v2.UserService/SetEmail",
  userID: "ACTOR",
  request: { userId, email },
});

beforeEach(() => {
  selects = [];
});

describe("extractEmailChange", () => {
  it("reads the address and user per method", () => {
    expect(extractEmailChange(setEmail("A@X.de"))).toEqual({ zitadelId: "Z1", email: "a@x.de" });
    expect(
      extractEmailChange({
        fullMethod: "/zitadel.user.v2.UserService/UpdateUser",
        request: { userId: "Z2", human: { email: { email: "b@x.de" } } },
      }),
    ).toEqual({ zitadelId: "Z2", email: "b@x.de" });
  });
  it("uses the caller for SetMyEmail", () => {
    expect(
      extractEmailChange({
        fullMethod: "/zitadel.auth.v1.AuthService/SetMyEmail",
        userID: "ME",
        request: { email: "c@x.de" },
      }),
    ).toEqual({ zitadelId: "ME", email: "c@x.de" });
  });
});

describe("checkEmailChange", () => {
  it("lets unrelated methods and calls without an address pass", async () => {
    expect(
      await checkEmailChange({ fullMethod: "/zitadel.user.v2.UserService/GetUserByID" }),
    ).toEqual({
      allow: true,
    });
    expect(
      await checkEmailChange({
        fullMethod: "/zitadel.user.v2.UserService/UpdateUser",
        request: { userId: "Z1", human: { profile: { givenName: "A" } } },
      }),
    ).toEqual({ allow: true });
    expect(await checkEmailChange({})).toEqual({ allow: true });
  });

  it("allows a free address", async () => {
    selects = [[{ id: "u1" }], []];
    expect(await checkEmailChange(setEmail("neu@x.de"))).toEqual({ allow: true });
  });

  it("rejects an address another on-duty user has", async () => {
    selects = [[{ id: "u1" }], [{ id: "u2" }]];
    expect(await checkEmailChange(setEmail("neu@x.de"))).toEqual({
      allow: false,
      message: EMAIL_TAKEN_MESSAGE,
    });
  });

  it("allows an unclaimed admin-created user's address for a not yet linked identity", async () => {
    selects = [[], [{ id: "u2" }], []]; // no own link, address taken, but taken user has no identity yet
    expect(await checkEmailChange(setEmail("neu@x.de"))).toEqual({ allow: true });
  });

  it("rejects an address of a user that already has another identity", async () => {
    selects = [[], [{ id: "u2" }], [{ id: "a9" }]];
    expect(await checkEmailChange(setEmail("neu@x.de"))).toMatchObject({ allow: false });
  });
});
