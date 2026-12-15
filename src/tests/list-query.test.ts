import { describe, expect, it } from "vitest";
import { buildListUrl, parseMulti, parsePagination } from "../lib/list-query.js";

describe("parsePagination", () => {
  it("defaults to page 1 and size 25", () => {
    expect(parsePagination({})).toEqual({ page: 1, pageSize: 25 });
  });
  it("accepts valid page and pageSize", () => {
    expect(parsePagination({ page: "3", pageSize: "50" })).toEqual({ page: 3, pageSize: 50 });
  });
  it("falls back for invalid, zero or negative pages", () => {
    expect(parsePagination({ page: "abc" }).page).toBe(1);
    expect(parsePagination({ page: "0" }).page).toBe(1);
    expect(parsePagination({ page: "-4" }).page).toBe(1);
  });
  it("rejects page sizes outside the allowed options", () => {
    expect(parsePagination({ pageSize: "7" }).pageSize).toBe(25);
    expect(parsePagination({ pageSize: "x" }).pageSize).toBe(25);
    expect(parsePagination({ pageSize: "100" }).pageSize).toBe(100);
  });
});

describe("parseMulti", () => {
  it("returns an empty list for undefined", () => {
    expect(parseMulti(undefined, ["a"])).toEqual([]);
  });
  it("drops unknown values and keeps order", () => {
    expect(parseMulti(["b", "x", "a"], ["a", "b"])).toEqual(["b", "a"]);
  });
});

describe("buildListUrl", () => {
  it("builds a url from current state", () => {
    expect(buildListUrl("/members", { q: "foo", page: 2 })).toBe("/members?q=foo&page=2");
  });
  it("lets overrides win and skips empty values", () => {
    expect(buildListUrl("/m", { q: "foo", sort: "name" }, { q: "", sort: "age" })).toBe(
      "/m?sort=age",
    );
    expect(buildListUrl("/m", { a: null, b: undefined })).toBe("/m?");
  });
  it("appends array values repeatedly", () => {
    expect(buildListUrl("/m", { s: ["a", "b"] })).toBe("/m?s=a&s=b");
  });
  it("encodes special characters", () => {
    expect(buildListUrl("/m", { q: "a b&c" })).toBe("/m?q=a+b%26c");
  });
  it("keeps zero as a value", () => {
    expect(buildListUrl("/m", { page: 0 })).toBe("/m?page=0");
  });
});
