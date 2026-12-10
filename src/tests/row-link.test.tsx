import { describe, it, expect } from "vitest";
import { RowLink } from "../components/row-link.js";

describe("RowLink", () => {
  it("renders a real link with the list link style", () => {
    const html = String(<RowLink href="/members/1">Müller</RowLink>);
    expect(html).toContain('href="/members/1"');
    expect(html).toContain('class="link link-hover"');
    expect(html).toContain("Müller");
  });
  it("appends extra classes", () => {
    expect(String(<RowLink href="/x" class="font-medium">A</RowLink>)).toContain('class="link link-hover font-medium"');
  });
});
