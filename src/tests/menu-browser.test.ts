// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

// happy-dom kennt die Popover-API nicht: hidePopover und :popover-open werden hier nachgebildet.
const DOM = `<button id="t" popovertarget="m">Menü</button>
<ul id="m" popover="auto" data-menu>
  <li><a id="a" href="#x">Link</a></li>
  <li><button id="b" type="button">Aktion</button></li>
  <li><button id="keep" type="button" data-menu-keep>Bleibt</button></li>
  <li><button id="off" type="button" disabled>Aus</button></li>
</ul><button id="outside">draußen</button>
<ul id="plain"><li><button id="p">kein Menü</button></li></ul>`;

const added: Array<[EventTarget, string, any]> = [];
for (const t of [document, window] as EventTarget[]) {
  const orig = t.addEventListener.bind(t);
  t.addEventListener = ((n: string, l: any, o?: any) => {
    added.push([t, n, l]);
    orig(n, l, o);
  }) as any;
}

let open = false;
const menu = () => document.getElementById("m") as HTMLElement;
const focusout = (from: string, to: string | null) => {
  const e = new FocusEvent("focusout", {
    bubbles: true,
    relatedTarget: to ? document.getElementById(to) : null,
  });
  document.getElementById(from)!.dispatchEvent(e);
};
const click = (id: string) =>
  document.getElementById(id)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));

beforeEach(async () => {
  added.splice(0).forEach(([t, n, l]) => t.removeEventListener(n, l));
  vi.resetModules();
  document.body.innerHTML = DOM;
  open = true;
  const m = menu();
  (m as any).hidePopover = vi.fn(() => {
    open = false;
  });
  const orig = m.matches.bind(m);
  m.matches = ((s: string) => (s === ":popover-open" ? open : orig(s))) as any;
  await import("../browser/menu.js");
});

describe("menu", () => {
  it("schließt, wenn der Fokus per Tab das Menü verlässt", () => {
    focusout("b", "outside");
    expect((menu() as any).hidePopover).toHaveBeenCalledTimes(1);
  });
  it("schließt auch, wenn der Fokus den Auslöser nach draußen verlässt", () => {
    focusout("t", "outside");
    expect((menu() as any).hidePopover).toHaveBeenCalledTimes(1);
  });
  it("bleibt offen beim Wechsel zwischen Auslöser und Einträgen", () => {
    focusout("t", "a");
    focusout("a", "b");
    focusout("b", "t");
    expect((menu() as any).hidePopover).not.toHaveBeenCalled();
  });
  it("lässt den Browser entscheiden, wenn kein Fokusziel da ist (Klick ins Leere)", () => {
    focusout("b", null);
    expect((menu() as any).hidePopover).not.toHaveBeenCalled();
  });
  it("tut nichts bei geschlossenem Menü oder fremden Elementen", () => {
    open = false;
    focusout("b", "outside");
    open = true;
    focusout("p", "outside");
    expect((menu() as any).hidePopover).not.toHaveBeenCalled();
  });
  it("schließt nach Auswahl eines Links oder Buttons", () => {
    click("a");
    expect((menu() as any).hidePopover).toHaveBeenCalledTimes(1);
    open = true;
    click("b");
    expect((menu() as any).hidePopover).toHaveBeenCalledTimes(2);
  });
  it("gibt den Fokus nach der Auswahl an den Auslöser zurück", () => {
    document.getElementById("b")!.focus();
    click("b");
    expect(document.activeElement).toBe(document.getElementById("t"));
  });
  it("bleibt offen bei data-menu-keep, deaktivierten Einträgen und Klicks außerhalb", () => {
    click("keep");
    click("off");
    click("p");
    click("outside");
    expect((menu() as any).hidePopover).not.toHaveBeenCalled();
  });
  it("schließt nicht doppelt, wenn das Menü schon zu ist", () => {
    open = false;
    click("a");
    expect((menu() as any).hidePopover).not.toHaveBeenCalled();
  });
});

describe("TitleSwitch", () => {
  const ts = () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<details id="title-switch" open><summary id="sum">Titel</summary><a id="ts-link" href="#y">Ansicht</a></details>',
    );
    return document.getElementById("title-switch") as HTMLDetailsElement;
  };
  const clickEv = (id: string) => {
    const e = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById(id)!.dispatchEvent(e);
    return e;
  };
  it("schließt bei Klick außerhalb und verschluckt den Klick", () => {
    const d = ts();
    const e = clickEv("outside");
    expect(d.open).toBe(false);
    expect(e.defaultPrevented).toBe(true);
  });
  it("bleibt bei Klick innen offen und lässt den Klick durch", () => {
    const d = ts();
    const e = clickEv("ts-link");
    expect(d.open).toBe(true);
    expect(e.defaultPrevented).toBe(false);
  });
  it("lässt Klicks durch, wenn das Dropdown zu ist", () => {
    const d = ts();
    d.open = false;
    expect(clickEv("outside").defaultPrevented).toBe(false);
  });
});
