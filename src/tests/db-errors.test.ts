import { describe, it, expect } from "vitest";
import { isInvalidUuidError } from "../lib/db-errors.js";

describe("isInvalidUuidError", () => {
  const pg = Object.assign(new Error('invalid input syntax for type uuid: "x"'), {
    code: "22P02",
  });

  it("detects the pg error, also wrapped in a cause chain", () => {
    expect(isInvalidUuidError(pg)).toBe(true);
    expect(isInvalidUuidError(new Error("Failed query", { cause: pg }))).toBe(true);
  });

  it("ignores other errors, including other 22P02 types", () => {
    expect(isInvalidUuidError(new Error("boom"))).toBe(false);
    expect(
      isInvalidUuidError(
        Object.assign(new Error("invalid input value for enum x"), { code: "22P02" }),
      ),
    ).toBe(false);
    expect(isInvalidUuidError(undefined)).toBe(false);
  });
});
