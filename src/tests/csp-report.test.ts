import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { logger } from "../lib/logger.js";
import { cspReportRoutes, parseCspReports } from "../routes/csp-report.js";

const post = (body: string) =>
  cspReportRoutes.request("/csp-report", {
    method: "POST",
    body,
    headers: { "content-type": "application/csp-report" },
  });

describe("parseCspReports", () => {
  it("reads the report-uri format", () => {
    expect(
      parseCspReports({
        "csp-report": {
          "effective-directive": "script-src",
          "blocked-uri": "inline",
          "document-uri": "https://a/x",
          "line-number": 3,
        },
      }),
    ).toEqual([
      {
        directive: "script-src",
        blocked: "inline",
        document: "https://a/x",
        source: undefined,
        line: 3,
      },
    ]);
  });
  it("reads the Reporting API format", () => {
    expect(
      parseCspReports([
        {
          type: "csp-violation",
          body: {
            effectiveDirective: "img-src",
            blockedURL: "https://e/i.png",
            documentURL: "https://a/",
          },
        },
      ]),
    ).toEqual([
      {
        directive: "img-src",
        blocked: "https://e/i.png",
        document: "https://a/",
        source: undefined,
        line: undefined,
      },
    ]);
  });
  it("ignores unrelated payloads", () => {
    expect(parseCspReports("x")).toEqual([]);
    expect(parseCspReports([null, 1, {}])).toEqual([]);
  });
  it("truncates long values", () => {
    expect(
      parseCspReports({ "csp-report": { "blocked-uri": "x".repeat(1000) } })[0].blocked,
    ).toHaveLength(300);
  });
});

describe("POST /csp-report", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.now() + 10 * 60_000));
  });
  afterEach(() => vi.useRealTimers());

  it("logs the violation and answers 204", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    const res = await post(
      JSON.stringify({
        "csp-report": { "effective-directive": "script-src", "blocked-uri": "inline" },
      }),
    );
    expect(res.status).toBe(204);
    expect(warn).toHaveBeenCalledWith(
      { csp: expect.objectContaining({ directive: "script-src", blocked: "inline" }) },
      expect.any(String),
    );
  });
  it("rejects invalid JSON", async () => expect((await post("{")).status).toBe(400));
  it("rejects oversized bodies", async () =>
    expect((await post(JSON.stringify({ a: "x".repeat(20_000) }))).status).toBe(413));
  it("rate-limits globally", async () => {
    vi.spyOn(logger, "warn").mockImplementation(() => {});
    vi.setSystemTime(new Date(Date.now() + 10 * 60_000)); // fresh window
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await post("{}")).status);
    expect(statuses.slice(0, 60).every((s) => s === 204)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});
