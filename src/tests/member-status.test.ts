import { describe, it, expect } from "vitest";
import { memberStatus, explainMember } from "../lib/member-status.js";

const none = { exitDate: null, deathDate: null };

describe("memberStatus", () => {
  it("reads the age limits from env and delegates to deriveMemberStatus", () => {
    expect(memberStatus({ ...none, deathDate: "2020-01-01" }, "1980-01-01", [])).toBe("deceased");
    expect(memberStatus({ ...none, exitDate: "2020-01-01" }, "1980-01-01", [])).toBe("left");
    expect(memberStatus(none, "1990-01-01", [])).toBe("supporting");
  });
  it("explainMember returns status and reason", () => {
    expect(explainMember({ ...none, exitDate: "2020-01-01" }, "1980-01-01", [])).toEqual({
      status: "left",
      reason: { kind: "left", date: "2020-01-01" },
    });
  });
});
