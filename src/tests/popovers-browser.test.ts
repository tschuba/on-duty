// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

// happy-dom kennt die Popover-API nicht: showPopover, hidePopover und :popover-open werden nachgebildet.
const DOM = `
<div id="rw"><div id="rt" data-role-popover="rp" tabindex="0">+2</div><div id="rp" popover="manual">Rollen</div></div>
<span id="w1" data-status-reason-wrap>
  <button id="b1" data-status-reason="p1" aria-expanded="false"><i id="i1"></i></button>
  <div id="p1" popover="manual" class="status-reason-popover"><a id="l1" href="/help/members#status">mehr</a></div>
</span>
<span id="w2" data-status-reason-wrap>
  <button id="b2" data-status-reason="p2" aria-expanded="false"></button>
  <div id="p2" popover="manual" class="status-reason-popover"></div>
</span>
<button id="outside">draußen</button>`;

const added: Array<[EventTarget, string, any]> = [];
for (const t of [document, window] as EventTarget[]) {
  const orig = t.addEventListener.bind(t);
  t.addEventListener = ((n: string, l: any, o?: any) => {
    added.push([t, n, l]);
    orig(n, l, o);
  }) as any;
}

const el = (id: string) => document.getElementById(id) as HTMLElement;
const isOpen = (id: string) => (el(id) as any)._open === true;
const fake = (id: string) => {
  const e = el(id) as any;
  e._open = false;
  e.showPopover = vi.fn(() => {
    e._open = true;
  });
  e.hidePopover = vi.fn(() => {
    e._open = false;
  });
  const orig = e.matches.bind(e);
  e.matches = (s: string) => (s === ":popover-open" ? e._open : orig(s));
};
const fire = (id: string, e: Event) => el(id).dispatchEvent(e);
const click = (id: string) =>
  fire(id, new MouseEvent("click", { bubbles: true, cancelable: true }));
const pointer = (type: string, id: string, related: string | null, pointerType = "mouse") => {
  const e = new Event(type, { bubbles: true }) as any;
  e.pointerType = pointerType;
  e.relatedTarget = related ? el(related) : null;
  fire(id, e);
};

beforeEach(async () => {
  added.splice(0).forEach(([t, n, l]) => t.removeEventListener(n, l));
  vi.resetModules();
  document.body.innerHTML = DOM;
  for (const id of ["rp", "p1", "p2"]) fake(id);
  (window as any).matchMedia = () => ({ matches: false });
  (globalThis as any).matchMedia = (window as any).matchMedia;
  await import("../browser/popovers.js");
});

describe("RolePopover", () => {
  it("zeigt bei Hover und Fokus und schließt bei Verlassen", () => {
    fire("rt", new MouseEvent("mouseover", { bubbles: true }));
    expect(isOpen("rp")).toBe(true);
    fire("rt", new MouseEvent("mouseout", { bubbles: true }));
    expect(isOpen("rp")).toBe(false);
    fire("rt", new FocusEvent("focusin", { bubbles: true }));
    expect(isOpen("rp")).toBe(true);
    fire("rt", new FocusEvent("focusout", { bubbles: true }));
    expect(isOpen("rp")).toBe(false);
  });
  it("ignoriert fremde Elemente", () => {
    fire("outside", new MouseEvent("mouseover", { bubbles: true }));
    expect(isOpen("rp")).toBe(false);
  });
});

describe("StatusReasonPopover", () => {
  it("blendet bei Maus-Hover ein und aus", () => {
    pointer("pointerover", "b1", "outside");
    expect(isOpen("p1")).toBe(true);
    expect(el("b1").getAttribute("aria-expanded")).toBe("true");
    pointer("pointerout", "b1", "outside");
    expect(isOpen("p1")).toBe(false);
    expect(el("b1").getAttribute("aria-expanded")).toBe("false");
  });
  it("ignoriert Touch und Bewegungen innerhalb des Wrappers", () => {
    pointer("pointerover", "b1", "outside", "touch");
    expect(isOpen("p1")).toBe(false);
    pointer("pointerover", "i1", "b1");
    expect(isOpen("p1")).toBe(false);
  });
  it("heftet per Klick an und löst per zweitem Klick", () => {
    click("b1");
    expect(isOpen("p1")).toBe(true);
    expect(el("b1").dataset.pinned).toBe("1");
    pointer("pointerout", "b1", "outside");
    expect(isOpen("p1")).toBe(true);
    click("b1");
    expect(isOpen("p1")).toBe(false);
    expect(el("b1").dataset.pinned).toBe("");
  });
  it("löst angeheftete Popover bei Klick daneben, nicht im eigenen Wrapper", () => {
    click("b1");
    click("l1");
    expect(isOpen("p1")).toBe(true);
    click("outside");
    expect(isOpen("p1")).toBe(false);
  });
  it("schließt andere angeheftete Popover beim Öffnen eines weiteren", () => {
    click("b1");
    click("b2");
    expect(isOpen("p2")).toBe(true);
    click("outside");
    expect(isOpen("p1")).toBe(false);
    expect(isOpen("p2")).toBe(false);
  });
  it("öffnet Links im Browser in neuem Tab, nicht in der installierten App", () => {
    click("l1");
    expect((el("l1") as HTMLAnchorElement).target).toBe("_blank");
    expect((el("l1") as HTMLAnchorElement).rel).toBe("noopener");
    (globalThis as any).matchMedia = () => ({ matches: true });
    (el("l1") as HTMLAnchorElement).target = "";
    click("l1");
    expect((el("l1") as HTMLAnchorElement).target).toBe("");
  });
  it("schließt alle mit Escape", () => {
    click("b1");
    fire("outside", new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(isOpen("p1")).toBe(false);
  });
});
