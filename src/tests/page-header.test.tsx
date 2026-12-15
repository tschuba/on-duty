import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FormActions, HeaderAction, PageHeader } from "../components/page-header.js";

const render = async (n: unknown) =>
  String(await (n as { toString(): Promise<string> | string }).toString());

describe("PageHeader", () => {
  it("renders h1, back link and actions", async () => {
    const html = await render(
      <PageHeader
        title="Titel"
        backHref="/liste"
        actions={<FormActions formId="f1" saveAndNew />}
      />,
    );
    expect(html).toContain("<h1");
    expect(html).toContain('href="/liste"');
    expect(html).toContain('form="f1"');
    expect(html).toContain('value="save_and_new"');
  });
  it("returnTo replaces backHref and the label becomes neutral", async () => {
    const html = await render(
      <PageHeader title="Titel" backHref="/liste" returnTo="/donations?page=2" />,
    );
    expect(html).toContain('href="/donations?page=2"');
    expect(html).not.toContain('href="/liste"');
    expect(html).toContain("← Zurück<");
    expect(html).not.toContain("Zurück zur Liste");
  });
  it("without returnTo the list fallback stays", async () => {
    const html = await render(<PageHeader title="Titel" backHref="/liste" />);
    expect(html).toContain("Zurück zur Liste");
  });
  it("gives every action aria-label and title; label hides per variant", async () => {
    const sec = await render(<HeaderAction icon="icon-[tabler--x]" label="Weg" href="/x" />);
    const pri = await render(
      <HeaderAction variant="primary" icon="icon-[tabler--check]" label="Ok" form="f" />,
    );
    expect(sec).toContain('aria-label="Weg"');
    expect(sec).toContain('title="Weg"');
    expect(sec).toContain("@max-2xl:hidden");
    expect(pri).toContain("@max-xl:hidden");
    expect(pri).not.toContain("@max-2xl:hidden");
  });
  it("endIcon sits behind the label and hides with it; without it nothing extra renders", async () => {
    const on = await render(
      <HeaderAction
        icon="icon-[tabler--users]"
        label="Nach Mitglied aufheben"
        href="/x"
        endIcon="icon-[tabler--x]"
      />,
    );
    const off = await render(
      <HeaderAction icon="icon-[tabler--users]" label="Nach Mitglied gruppieren" href="/x" />,
    );
    expect(on).toContain("tabler--x");
    expect(on.indexOf("tabler--x")).toBeGreaterThan(on.indexOf("Nach Mitglied aufheben</span>"));
    // Das × blendet mit dem Label aus (gleiche Container-Query-Klasse).
    expect(on.match(/@max-2xl:hidden/g)).toHaveLength(2);
    expect(off).not.toContain("tabler--x");
    expect(off.match(/@max-2xl:hidden/g)).toHaveLength(1);
  });
  it("endIcon follows hideLabel so a toggle stays icon-only in a narrow header", async () => {
    const html = await render(
      <HeaderAction
        icon="icon-[tabler--users]"
        label="Weg"
        href="/x"
        endIcon="icon-[tabler--x]"
        hideLabel="@max-[1090px]:hidden"
      />,
    );
    expect(html.match(/@max-\[1090px\]:hidden/g)).toHaveLength(2);
    expect(html).not.toContain("@max-2xl:hidden");
  });
  it("attrs reach the link so an active toggle can carry aria-current", async () => {
    const html = await render(
      <HeaderAction
        icon="icon-[tabler--users]"
        label="Aktiv"
        href="/x"
        attrs={{ "aria-current": "true" }}
      />,
    );
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('href="/x"');
  });
});

describe("no freestanding <h1> in routes", () => {
  it("only login keeps its own h1 (bare 403 strings are ignored) keep their own h1", () => {
    const dir = new URL("../routes/", import.meta.url);
    const offenders = readdirSync(dir).filter(
      (f) => f !== "login.tsx" && /<h1\s/.test(readFileSync(new URL(f, dir), "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});

describe("ActionMenu (mobile menu)", () => {
  it("passes the form to the menu entry so it submits", async () => {
    const { ActionMenu } = await import("../components/page-header.js");
    const html = String(
      await (<ActionMenu items={[{ icon: "icon-[tabler--ban]", label: "Aus", form: "f1" }]} />),
    );
    const menu = html.slice(html.indexOf("popover"));
    expect(menu).toContain('type="submit"');
    expect(menu).toContain('form="f1"');
  });
});

describe("Einstiegslinks merken den Aufrufer (data-return)", () => {
  it("MemberLink (Spenden, Spender, …) und RowLink ret tragen data-return; ohne ret nicht", async () => {
    const { MemberLink } = await import("../components/member-mark.js");
    const { RowLink, rowClick } = await import("../components/row-link.js");
    const member = String(
      await (
        <MemberLink memberId="m1" canLink>
          Anna
        </MemberLink>
      ),
    );
    expect(member).toContain('href="/members/m1"');
    expect(member).toContain("data-return");
    expect(
      String(
        await (
          <MemberLink memberId="m1" canLink={false}>
            Anna
          </MemberLink>
        ),
      ),
    ).not.toContain("<a");
    expect(
      String(
        await (
          <RowLink href="/x/1" ret>
            A
          </RowLink>
        ),
      ),
    ).toContain("data-return");
    expect(String(await (<RowLink href="/x/1">A</RowLink>))).not.toContain("data-return");
    expect(rowClick("/x/1", true)).toBe(
      "window.location='/x/1?returnTo='+encodeURIComponent(location.pathname+location.search)",
    );
    expect(rowClick("/x/1?a=1", true)).toContain("/x/1?a=1&returnTo=");
    expect(rowClick("/x/1")).toBe("window.location='/x/1'");
  });
});
