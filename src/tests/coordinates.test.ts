import { describe, expect, it } from "vitest";
import { osmUrl, parseCoordinates, validateLocation } from "../lib/coordinates.js";

describe("validateLocation", () => {
  it("accepts empty and valid pairs", () => {
    expect(validateLocation("", "")).toEqual({});
    expect(validateLocation("48.1", "11,5")).toEqual({});
    expect(validateLocation("-90", "180")).toEqual({});
  });
  it("flags out-of-range and non-numeric values", () => {
    expect(validateLocation("90.1", "11")).toEqual({ latitude: "invalid" });
    expect(validateLocation("48", "-180.5")).toEqual({ longitude: "invalid" });
    expect(validateLocation("abc", "11")).toEqual({ latitude: "invalid" });
  });
  it("requires both coordinates together", () => {
    expect(validateLocation("48", "")).toEqual({ longitude: "pair" });
    expect(validateLocation("", "11")).toEqual({ latitude: "pair" });
  });
  it("keeps 'invalid' over 'pair' on the same field", () => {
    expect(validateLocation("", "999")).toEqual({ longitude: "invalid", latitude: "pair" });
  });
});

describe("osmUrl", () => {
  it("builds marker and map links", () => {
    expect(osmUrl("48.1", 11.5)).toBe(
      "https://www.openstreetmap.org/?mlat=48.1&mlon=11.5#map=17/48.1/11.5",
    );
  });
});

describe("parseCoordinates", () => {
  it("returns empty strings for blank input", () => {
    expect(parseCoordinates("  ")).toEqual({ latitude: "", longitude: "" });
  });
  it.each([
    ["48.137154, 11.576124"],
    ["48.137154 11.576124"],
    ["48.137154; 11.576124"],
    ["48,137154; 11,576124"],
    ["48.137154° 11.576124°"],
  ])("parses %s", (raw) => {
    expect(parseCoordinates(raw)).toEqual({ latitude: "48.137154", longitude: "11.576124" });
  });
  it("pads to six decimals", () => {
    expect(parseCoordinates("48.1, -11")).toEqual({
      latitude: "48.100000",
      longitude: "-11.000000",
    });
  });
  it("reports errors for garbage, single values and out-of-range", () => {
    for (const raw of ["abc", "48.1", "91, 11", "48, 181", "1;2;3"]) {
      expect(parseCoordinates(raw)).toEqual({ latitude: "", longitude: "", error: true });
    }
  });
});
