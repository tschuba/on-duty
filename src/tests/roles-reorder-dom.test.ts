// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const DOM = `<details data-section="a" open></details><details data-section="b" open></details>
<table><tbody data-reorder-url="/roles/reorder">
  <tr data-id="1" draggable="true"></tr><tr data-id="2" draggable="true"></tr><tr data-id="3"></tr>
</tbody></table>`;
const row = (id: string) => document.querySelector(`tr[data-id="${id}"]`) as HTMLElement;
const ids = () =>
  [...document.querySelectorAll("tr[data-id]")].map((r) => (r as HTMLElement).dataset.id);
const drag = (type: string, el: Element, init: Record<string, unknown> = {}) => {
  const e = new Event(type, { bubbles: true, cancelable: true }) as any;
  Object.assign(e, init);
  el.dispatchEvent(e);
  return e;
};
const added: Array<[EventTarget, string, any]> = [];
const orig = document.addEventListener.bind(document);
document.addEventListener = ((n: string, l: any, o?: any) => {
  added.push([document, n, l]);
  orig(n, l, o);
}) as any;

const load = async () => {
  added.splice(0).forEach(([t, n, l]) => t.removeEventListener(n, l));
  vi.resetModules();
  document.body.innerHTML = DOM;
  // happy-dom liefert `draggable` nicht aus dem Attribut.
  for (const r of document.querySelectorAll<HTMLElement>("tr[draggable]"))
    Object.defineProperty(r, "draggable", { value: true });
  await import("../browser/roles-reorder.js");
};

describe("roles reorder", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("closes the sections remembered as closed", async () => {
    localStorage.setItem("roleSectionsClosed", JSON.stringify(["b"]));
    await load();
    const [a, b] = document.querySelectorAll<HTMLDetailsElement>("details");
    expect(a.open).toBe(true);
    expect(b.open).toBe(false);
  });

  it("stores the closed sections on toggle", async () => {
    await load();
    const a = document.querySelector("details") as HTMLDetailsElement;
    a.open = false;
    a.dispatchEvent(new Event("toggle"));
    expect(JSON.parse(localStorage.getItem("roleSectionsClosed")!)).toEqual(["a"]);
  });

  it("moves a dragged row, posts the new order and reloads", async () => {
    await load();
    const fetchMock = vi.fn().mockResolvedValue({});
    vi.stubGlobal("fetch", fetchMock);
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, reload },
      configurable: true,
    });
    row("2").getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    Object.defineProperty(row("2"), "offsetHeight", { value: 10 });
    const dt = { effectAllowed: "" };
    drag("dragstart", row("1"), { dataTransfer: dt });
    expect(dt.effectAllowed).toBe("move");
    const over = drag("dragover", row("2"), { clientY: 9 });
    expect(over.defaultPrevented).toBe(true);
    expect(ids()).toEqual(["2", "1", "3"]);
    drag("dragend", row("1"));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/roles/reorder");
    expect(init.method).toBe("POST");
    expect((init.body as URLSearchParams).getAll("id")).toEqual(["2", "1", "3"]);
    await Promise.resolve();
    await Promise.resolve();
    expect(reload).toHaveBeenCalled();
  });

  it("ignores rows that are not draggable and dragend without a drag", async () => {
    await load();
    const fetchMock = vi.fn().mockResolvedValue({});
    vi.stubGlobal("fetch", fetchMock);
    drag("dragstart", row("3"), { dataTransfer: { effectAllowed: "" } });
    const over = drag("dragover", row("1"), { clientY: 0 });
    expect(over.defaultPrevented).toBe(false);
    drag("dragend", row("3"));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
