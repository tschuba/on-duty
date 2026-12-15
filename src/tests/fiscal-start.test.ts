import { describe, it, expect } from "vitest";
import { cutoffFromStart, startFromCutoff } from "../lib/fiscal-start.js";

describe("fiscal start <-> cutoff", () => {
  it("uses the previous day as cutoff", () => {
    expect(cutoffFromStart("01-01")).toBe("12-31");
    expect(cutoffFromStart("07-01")).toBe("06-30");
    expect(cutoffFromStart("04-15")).toBe("04-14");
    expect(cutoffFromStart("05-01")).toBe("04-30");
    expect(cutoffFromStart("08-01")).toBe("07-31");
  });
  it("maps 1 March to the last day of February", () => {
    expect(cutoffFromStart("03-01")).toBe("02-29");
    expect(cutoffFromStart("03-02")).toBe("03-01");
  });
  it("rejects invalid starts, including 29 Feb", () => {
    for (const v of ["", "x", "02-29", "02-30", "04-31", "13-01", "00-05", "07-00", "7-1"])
      expect(cutoffFromStart(v)).toBe("");
  });
  it("maps a cutoff back to the start", () => {
    expect(startFromCutoff("12-31")).toBe("01-01");
    expect(startFromCutoff("06-30")).toBe("07-01");
    expect(startFromCutoff("04-14")).toBe("04-15");
    expect(startFromCutoff("02-29")).toBe("03-01");
    expect(startFromCutoff("02-28")).toBe("03-01");
    expect(startFromCutoff("")).toBe("");
    expect(startFromCutoff("zz")).toBe("");
  });
  it("round-trips every day except 29 Feb", () => {
    const dim = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    for (let m = 1; m <= 12; m++)
      for (let d = 1; d <= dim[m - 1]; d++) {
        const start = `${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        expect(startFromCutoff(cutoffFromStart(start))).toBe(start);
      }
  });
});
