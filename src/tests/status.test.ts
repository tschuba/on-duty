import { describe, it, expect } from "vitest";
import {
  ageGroupOf,
  deriveMemberStatus,
  explainMemberStatus,
  ageLimitDate,
} from "../lib/status.js";

const YOUTH_LIMIT = 18;
const CHILDREN_LIMIT = 12;
const TODAY = new Date();

function age(years: number, daysOffset = 0): string {
  const d = new Date(TODAY);
  d.setFullYear(d.getFullYear() - years);
  d.setDate(d.getDate() + daysOffset);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const activeRole = {
  id: "aktives_mitglied",
  title: "Aktives Mitglied",
  grantsActiveStatus: true,
  isProtected: false,
  sortOrder: 0,
  typeId: "t1",
};
const passiveRole = {
  id: "passives_mitglied",
  title: "Passives Mitglied",
  grantsActiveStatus: false,
  isProtected: false,
  sortOrder: 0,
  typeId: "t1",
};

function assignment(role: typeof activeRole, to: string | null = null) {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    memberId: "00000000-0000-0000-0000-000000000002",
    memberRoleId: role.id,
    from: "2020-01-01",
    to,
    autoClosed: false,
    note: null,
    role,
  };
}

function member(
  overrides: Partial<{
    exitDate: string | null;
    deathDate: string | null;
    birthDate: string | null;
  }> = {},
) {
  return {
    exitDate: null,
    deathDate: null,
    birthDate: age(30),
    ...overrides,
  };
}

describe("deriveMemberStatus", () => {
  it("left when exitDate set", () => {
    expect(
      deriveMemberStatus(
        member({ exitDate: "2023-01-01" }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("left");
  });

  it("deceased when deathDate set", () => {
    expect(
      deriveMemberStatus(
        member({ deathDate: "2023-01-01" }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("deceased");
  });

  it("deceased takes priority over exitDate and active role", () => {
    expect(
      deriveMemberStatus(
        member({ exitDate: "2023-01-01", deathDate: "2023-01-01" }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("deceased");
  });

  it("active when open active-role assignment and age >= youth limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(25) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("active");
  });

  it("youth when open active-role assignment and age between limits", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(15) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("youth");
  });

  it("youth on exact day before birthday that would reach youth limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(YOUTH_LIMIT, 1) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("youth");
  });

  it("active on exact birthday reaching youth limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(YOUTH_LIMIT, 0) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("active");
  });

  it("children when open active-role assignment and age < children limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(8) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("children");
  });

  it("children on exact day before birthday that would reach children limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(CHILDREN_LIMIT, 1) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("children");
  });

  it("youth on exact birthday reaching children limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(CHILDREN_LIMIT, 0) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
      ),
    ).toBe("youth");
  });

  it("supporting when no active-role assignment", () => {
    expect(deriveMemberStatus(member(), [], CHILDREN_LIMIT, YOUTH_LIMIT)).toBe("supporting");
  });

  it("supporting when active role ended before the age limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(70) }),
        [assignment(activeRole, "2020-06-01")],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
      ),
    ).toBe("supporting");
  });

  it("supporting under limit with only non-granting role", () => {
    expect(
      deriveMemberStatus(member(), [assignment(passiveRole)], CHILDREN_LIMIT, YOUTH_LIMIT),
    ).toBe("supporting");
  });

  it("passive when open active role and age limit reached", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(66) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
      ),
    ).toBe("passive");
  });

  it("passive when active role ended after the age limit", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(70) }),
        [
          assignment(
            activeRole,
            "2030-01-01".replace("2030", String(new Date().getFullYear() - 1)),
          ),
        ],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
      ),
    ).toBe("passive");
  });

  it("active on day before age limit, passive on the limit day", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: age(65, 1) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
      ),
    ).toBe("active");
    expect(
      deriveMemberStatus(
        member({ birthDate: age(65, 0) }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
      ),
    ).toBe("passive");
  });
});

describe("age boundaries stay in sync (deriveMemberStatus vs ageGroupOf)", () => {
  const today = new Date(2026, 5, 15);
  const born = (years: number) => `${2026 - years}-06-15`;
  const role = [assignment(activeRole)];
  it.each([
    [11, "children", "children"],
    [12, "youth", "youth"],
    [17, "youth", "youth"],
    [18, "adult", "active"],
    [64, "adult", "active"],
    [65, "senior", "passive"],
  ] as const)("age %i → group %s, status %s", (years, group, status) => {
    expect(ageGroupOf(born(years), 12, 18, 65, today)).toBe(group);
    expect(deriveMemberStatus(member({ birthDate: born(years) }), role, 12, 18, 65, today)).toBe(
      status,
    );
  });
});

describe("without birth date", () => {
  const noBirth = () => member({ birthDate: null });
  const far = new Date(2100, 0, 1); // weit jenseits jeder Altersgrenze: darf nichts altersbedingt kippen oder werfen

  it("ageGroupOf is unknown", () => {
    expect(ageGroupOf(null, 12, 18, 65)).toBe("unknown");
    expect(ageGroupOf(undefined, 12, 18, 65)).toBe("unknown");
  });
  it("running active role -> active (adult below the age limit), never children/youth/passive", () => {
    for (const today of [new Date(), far]) {
      expect(
        explainMemberStatus(
          noBirth(),
          [assignment(activeRole)],
          CHILDREN_LIMIT,
          YOUTH_LIMIT,
          65,
          today,
        ),
      ).toEqual({
        status: "active",
        reason: { kind: "runningRoleNoBirthDate", roleTitle: "Aktives Mitglied" },
      });
    }
  });
  it("no running active role -> supporting, with the usual reasons", () => {
    expect(explainMemberStatus(noBirth(), [], CHILDREN_LIMIT, YOUTH_LIMIT, 65, far)).toEqual({
      status: "supporting",
      reason: { kind: "noOpenRole" },
    });
    expect(
      explainMemberStatus(
        noBirth(),
        [assignment(passiveRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
        far,
      ).reason,
    ).toEqual({ kind: "openRoleNotActive", roleTitle: "Passives Mitglied" });
  });
  it("exit and death still win", () => {
    expect(
      deriveMemberStatus(
        member({ birthDate: null, exitDate: "2023-01-01" }),
        [assignment(activeRole)],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
      ),
    ).toBe("left");
    expect(
      deriveMemberStatus(
        member({ birthDate: null, deathDate: "2023-01-01" }),
        [],
        CHILDREN_LIMIT,
        YOUTH_LIMIT,
        65,
      ),
    ).toBe("deceased");
  });
});

describe("explainMemberStatus", () => {
  const ex = (m: ReturnType<typeof member>, a: ReturnType<typeof assignment>[], limit = 65) =>
    explainMemberStatus(m, a, CHILDREN_LIMIT, YOUTH_LIMIT, limit);

  it("deceased vor left, mit Datum", () => {
    expect(ex(member({ deathDate: "2023-02-02", exitDate: "2023-01-01" }), []).reason).toEqual({
      kind: "deceased",
      date: "2023-02-02",
    });
    expect(ex(member({ exitDate: "2023-01-01" }), []).reason).toEqual({
      kind: "left",
      date: "2023-01-01",
    });
  });
  it("runningRole nennt Funktion und Alter", () => {
    expect(ex(member({ birthDate: age(15) }), [assignment(activeRole)])).toEqual({
      status: "youth",
      reason: { kind: "runningRole", roleTitle: "Aktives Mitglied", age: 15 },
    });
  });
  it("noOpenRole / openRoleNotActive", () => {
    expect(ex(member(), []).reason).toEqual({ kind: "noOpenRole" });
    expect(ex(member(), [assignment(activeRole, "2021-01-01")]).reason).toEqual({
      kind: "noOpenRole",
    });
    expect(ex(member(), [assignment(passiveRole)]).reason).toEqual({
      kind: "openRoleNotActive",
      roleTitle: "Passives Mitglied",
    });
  });
  it("passiveAtCutoff / noRoleAtCutoff mit Stichtag", () => {
    const birthDate = age(70);
    const cutoff = ageLimitDate(birthDate, 65);
    expect(ex(member({ birthDate }), [assignment(activeRole)]).reason).toEqual({
      kind: "passiveAtCutoff",
      roleTitle: "Aktives Mitglied",
      age: 70,
      cutoff,
      limit: 65,
    });
    expect(ex(member({ birthDate }), []).reason).toEqual({
      kind: "noRoleAtCutoff",
      cutoff,
      limit: 65,
    });
  });
  it("Status stimmt immer mit deriveMemberStatus überein", () => {
    for (const y of [5, 14, 30, 64, 65, 80])
      for (const a of [
        [],
        [assignment(activeRole)],
        [assignment(passiveRole)],
        [assignment(activeRole, "2021-01-01")],
      ]) {
        const m = member({ birthDate: age(y) });
        expect(ex(m, a).status).toBe(deriveMemberStatus(m, a, CHILDREN_LIMIT, YOUTH_LIMIT, 65));
      }
  });
});
