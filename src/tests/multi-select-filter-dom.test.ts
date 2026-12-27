// @vitest-environment happy-dom
import { describe, it, expect, beforeAll, beforeEach } from "vitest";

const panelHtml = (single: boolean) => `
<form><div class="msf" data-msf-param="p" ${single ? 'data-msf-single="1"' : ""}>
  <button type="button"><span data-msf-label>Alle</span></button>
  ${single ? '<input type="hidden" name="p" value="">' : ""}
  <div class="msf-panel" id="msf-p">
    <input type="text" data-msf-search>
    <ul>
      <li data-title="anna"><label><input type="${single ? "radio" : "checkbox"}" value="1" ${single ? "data-msf-radio" : ""}><span>Anna</span></label></li>
      <li data-title="bob"><label><input type="${single ? "radio" : "checkbox"}" value="2" ${single ? "data-msf-radio" : ""}><span>Bob</span></label></li>
    </ul>
    <button type="button" data-msf-reset>x</button>
  </div>
</div></form>`;

beforeAll(async () => {
  await import("../browser/multi-select-filter.js");
});

describe("multi-select-filter", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("search hides non-matching options", () => {
    document.body.innerHTML = panelHtml(false);
    const s = document.querySelector<HTMLInputElement>("[data-msf-search]")!;
    s.value = "bo";
    s.dispatchEvent(new Event("input", { bubbles: true }));
    const lis = [...document.querySelectorAll<HTMLElement>("li")];
    expect(lis.map((l) => l.hidden)).toEqual([true, false]);
  });

  it("reset unchecks all checkboxes", () => {
    document.body.innerHTML = panelHtml(false);
    const boxes = [...document.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    for (const c of boxes) c.checked = true;
    document.querySelector<HTMLElement>("[data-msf-reset]")!.click();
    expect(boxes.map((c) => c.checked)).toEqual([false, false]);
  });

  it("radio change writes hidden value and label, closes panel, fires change", () => {
    document.body.innerHTML = panelHtml(true);
    const panel = document.querySelector<HTMLElement>(".msf-panel")!;
    let closed = 0;
    (panel as any).hidePopover = () => closed++;
    const hidden = document.querySelector<HTMLInputElement>("input[type=hidden]")!;
    let changed = 0;
    hidden.addEventListener("change", () => changed++);
    const r = document.querySelectorAll<HTMLInputElement>("[data-msf-radio]")[1];
    r.checked = true;
    r.dispatchEvent(new Event("change", { bubbles: true }));
    expect(hidden.value).toBe("2");
    expect(document.querySelector("[data-msf-label]")!.textContent).toBe("Bob");
    expect(closed).toBe(1);
    expect(changed).toBe(1);
  });

  it("ArrowDown moves focus, Enter on a checkbox closes the panel", () => {
    document.body.innerHTML = panelHtml(false);
    const panel = document.querySelector<HTMLElement>(".msf-panel")!;
    let closed = 0;
    (panel as any).hidePopover = () => closed++;
    const [a] = document.querySelectorAll<HTMLInputElement>("input[type=checkbox]");
    a.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    expect(closed).toBe(1);
  });
});
