// @vitest-environment happy-dom
import { describe, it, expect, beforeAll } from "vitest";
import { EntityPicker, PickerOptions } from "../components/entity-picker.js";

// Modul einmal importieren (bindet document.body-Listener einmalig); pro Test wird nur das DOM neu aufgebaut.
beforeAll(async () => {
  await import("../browser/entity-picker.js");
});

function mount() {
  document.body.innerHTML = `<form>${String(<EntityPicker id="pid" name="personId" searchUrl="/s" required />)}</form>`;
  (window as any).pickerSync(document.querySelector("[data-picker]"));
  const input = document.querySelector<HTMLInputElement>(".picker-input")!;
  const ul = document.querySelector<HTMLElement>(".picker-list")!;
  ul.innerHTML = String(
    <PickerOptions
      options={[
        { id: "1", name: "Anna" },
        { id: "2", name: "Bob", sub: "Ort" },
      ]}
    />,
  );
  ul.hidden = false;
  [...ul.children].forEach((o, n) => {
    o.id = `o${n}`;
  });
  return { input, ul, hidden: document.getElementById("pid") as HTMLInputElement };
}
const key = (el: Element, k: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));

describe("EntityPicker", () => {
  it("sets hx-swap itself so a form-level hx-swap=none (overlay) is not inherited", () => {
    const { input } = mount();
    expect(input.getAttribute("hx-swap")).toBe("innerHTML");
  });

  it("arrow + Enter selects, × clears", () => {
    const { input, hidden } = mount();
    key(input, "ArrowDown");
    key(input, "ArrowDown");
    expect(input.getAttribute("aria-activedescendant")).toBe("o1");
    key(input, "Enter");
    expect(hidden.value).toBe("2");
    expect(input.value).toBe("Bob");
    expect(input.readOnly).toBe(true);
    document.querySelector<HTMLElement>(".picker-clear")!.click();
    expect(hidden.value).toBe("");
    expect(input.readOnly).toBe(false);
  });
  it("Escape closes; required message until selected", () => {
    const { input, ul } = mount();
    expect(input.validationMessage).not.toBe("");
    key(input, "Escape");
    expect(ul.hidden).toBe(true);
  });
  it("escapes names in markup", () => {
    expect(String(<PickerOptions options={[{ id: "1", name: "<b>x</b>" }]} />)).not.toContain(
      "<b>x",
    );
  });
});

describe("EntityPicker multiple", () => {
  it("adds a chip with the class from data-chip-class, once", () => {
    document.body.innerHTML = String(<EntityPicker name="ids" searchUrl="/s" multiple />);
    const root = document.querySelector<HTMLElement>("[data-picker]")!;
    const add = (window as any).pickerAddChip;
    expect(add(root, "7", "Anna")).toBe(true);
    expect(add(root, "7", "Anna")).toBe(false);
    const x = root.querySelector("[data-chip] button")!;
    expect(x.className).toContain("picker-chip-remove");
    expect(x.className).toBe(root.dataset.chipClass);
    let changed = 0;
    root.addEventListener("picker:change", () => changed++);
    (x as HTMLElement).click();
    expect(changed).toBe(1);
    expect(root.querySelector("[data-chip]")).toBeNull();
  });
});
