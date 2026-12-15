import { beforeEach, describe, expect, it, vi } from "vitest";

const { span, startActiveSpan } = vi.hoisted(() => {
  const span = { setStatus: vi.fn(), end: vi.fn() };
  const startActiveSpan = vi.fn((_name: string, cb: (s: typeof span) => unknown) => cb(span));
  return { span, startActiveSpan };
});

vi.mock("@opentelemetry/api", () => ({
  trace: { getTracer: () => ({ startActiveSpan }) },
  SpanStatusCode: { ERROR: 2 },
}));

import { withSpan } from "../lib/span.js";

describe("withSpan", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the result of sync and async callbacks and ends the span", async () => {
    expect(await withSpan("a", () => 1)).toBe(1);
    expect(await withSpan("b", async () => "x")).toBe("x");
    expect(startActiveSpan.mock.calls.map((c) => c[0])).toEqual(["a", "b"]);
    expect(span.end).toHaveBeenCalledTimes(2);
    expect(span.setStatus).not.toHaveBeenCalled();
  });

  it("marks the span as error, rethrows and still ends it", async () => {
    await expect(
      withSpan("c", () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(span.setStatus).toHaveBeenCalledWith({ code: 2 });
    expect(span.end).toHaveBeenCalledTimes(1);
  });
});

describe("withSpan without SDK", () => {
  it("is a transparent no-op with the real API", async () => {
    vi.resetModules();
    vi.doUnmock("@opentelemetry/api");
    const { withSpan: real } = await import("../lib/span.js");
    expect(await real("x", async () => 42)).toBe(42);
    await expect(
      real("y", () => {
        throw new Error("e");
      }),
    ).rejects.toThrow("e");
  });
});
