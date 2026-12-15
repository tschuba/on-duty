import { describe, it, expect } from "vitest";
import { Menu } from "../components/menu.js";

const html = (n: unknown) => String(n);

describe("Menu", () => {
  it("rendert Auslöser und Popover mit gemeinsamer Id und Anker", () => {
    const out = html(
      <Menu id="x" label="Weitere Aktionen" trigger={<i>…</i>}>
        <li>Eintrag</li>
      </Menu>,
    );
    expect(out).toContain('popovertarget="x"');
    expect(out).toContain('id="x"');
    expect(out).toContain('popover="auto"');
    expect(out).toContain("anchor-name:--x");
    expect(out).toContain("position-anchor:--x");
    expect(out).toContain("data-menu");
  });
  it("beschriftet den Auslöser und meldet das Menü an", () => {
    const out = html(<Menu id="x" label="Weitere Aktionen" trigger="…" />);
    expect(out).toContain('aria-label="Weitere Aktionen"');
    expect(out).toContain('title="Weitere Aktionen"');
    expect(out).toContain('aria-haspopup="menu"');
  });
  it("setzt Ausrichtung, Richtung und Klassen", () => {
    expect(html(<Menu id="a" label="l" trigger="t" />)).not.toContain("menu-start");
    expect(html(<Menu id="a" label="l" trigger="t" align="start" />)).toContain(
      "menu-pop menu-start ",
    );
    expect(html(<Menu id="a" label="l" trigger="t" align="center" top />)).toContain(
      "menu-pop menu-center menu-top ",
    );
    expect(html(<Menu id="a" label="l" trigger="t" top />)).toContain("menu-pop menu-top ");
    expect(html(<Menu id="a" label="l" trigger="t" class="w-72" triggerClass="btn" />)).toMatch(
      /w-72/,
    );
  });
  it("vergibt ohne Id fortlaufend eindeutige Ids", () => {
    const a = html(<Menu label="l" trigger="t" />).match(/id="(menu-\d+)"/)![1];
    const b = html(<Menu label="l" trigger="t" />).match(/id="(menu-\d+)"/)![1];
    expect(a).not.toBe(b);
  });
  it("rendert im Panel-Modus ein div ohne menu-Klasse und meldet einen Dialog", () => {
    const out = html(
      <Menu id="p" panel label="l" trigger="t">
        <form />
      </Menu>,
    );
    expect(out).toContain('aria-haspopup="dialog"');
    expect(out).toContain('<div id="p" popover="auto"');
    expect(out).not.toContain("<ul");
    expect(out).not.toMatch(/class="[^"]*\bmenu bg-base-200/);
  });
});
