import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { StatsBar, SummaryBadge } from "../components/stats-bar.js";

const html = async (el: unknown) =>
  (await new Hono().get("/", (c) => c.html(el as never)).request("/")).text();

describe("StatsBar", () => {
  it("renders key, body, summary and tiered badges", async () => {
    const out = await html(
      <StatsBar
        storageKey="x_statsVisible"
        summary={
          <SummaryBadge tone="badge-soft" tier={2}>
            5 A
          </SummaryBadge>
        }
      >
        inhalt
      </StatsBar>,
    );
    expect(out).toContain('data-key="x_statsVisible"');
    expect(out).toContain("data-stats-body");
    expect(out).toContain("inhalt");
    expect(out).toContain("hidden @2xl:inline-flex");
  });
  it("shows tier 0 badges always", async () => {
    expect(await html(<SummaryBadge tone="t">1</SummaryBadge>)).not.toContain("hidden");
  });
});
