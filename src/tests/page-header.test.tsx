import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FormActions, HeaderAction, PageHeader } from "../components/page-header.js";

const render = async (n: unknown) => String(await (n as { toString(): Promise<string> | string }).toString());

describe("PageHeader", () => {
  it("renders h1, back link and actions", async () => {
    const html = await render(<PageHeader title="Titel" backHref="/liste" actions={<FormActions formId="f1" saveAndNew />} />);
    expect(html).toContain("<h1");
    expect(html).toContain('href="/liste"');
    expect(html).toContain('form="f1"');
    expect(html).toContain('value="save_and_new"');
  });
  it("gives every action aria-label and title; label hides per variant", async () => {
    const sec = await render(<HeaderAction icon="icon-[tabler--x]" label="Weg" href="/x" />);
    const pri = await render(<HeaderAction variant="primary" icon="icon-[tabler--check]" label="Ok" form="f" />);
    expect(sec).toContain('aria-label="Weg"');
    expect(sec).toContain('title="Weg"');
    expect(sec).toContain("@max-2xl:hidden");
    expect(pri).toContain("@max-xl:hidden");
    expect(pri).not.toContain("@max-2xl:hidden");
  });
});

describe("no freestanding <h1> in routes", () => {
  it("only login keeps its own h1 (bare 403 strings are ignored) keep their own h1", () => {
    const dir = new URL("../routes/", import.meta.url);
    const offenders = readdirSync(dir).filter((f) => f !== "login.tsx" && /<h1\s/.test(readFileSync(new URL(f, dir), "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("ActionMenu (mobile menu)", () => {
  it("passes the form to the menu entry so it submits", async () => {
    const { ActionMenu } = await import("../components/page-header.js");
    const html = String(await (<ActionMenu items={[{ icon: "icon-[tabler--ban]", label: "Aus", form: "f1" }]} />));
    const menu = html.slice(html.indexOf("popover"));
    expect(menu).toContain('type="submit"');
    expect(menu).toContain('form="f1"');
  });
});
