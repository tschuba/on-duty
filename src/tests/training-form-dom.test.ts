// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const DOM = `<form id="f"><div data-picker-id="training-trainingId" id="p">
<input type="hidden" id="tid" name="trainingId" value="">
<input class="picker-input" id="pi"><button class="picker-clear" hidden></button></div>
<input type="hidden" id="training-restore" value="">
<input type="hidden" id="training-title" name="title" value="">
<div id="training-hint" data-existing="Vorhanden" data-create="Neu" data-similar="Ähnlich: {name}" data-use="Nehmen" data-restore="Wiederherstellen {name}?" data-required="Pflicht"></div>
<input name="organizer" id="org"></form>`;
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const emit = (type: string, detail?: object) =>
  $("p").dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));

describe("training form", () => {
  beforeEach(async () => {
    vi.resetModules();
    delete (window as any).__trainingFormBound;
    delete (window as any).__trainingSimilar;
    document.body.innerHTML = DOM;
    await import("../browser/training-form.js");
  });

  it("select shows hint and fills organizer", () => {
    emit("picker:select", { name: "X", organizer: "THW" });
    expect($("org").value).toBe("THW");
    expect($("training-hint").textContent).toBe("Vorhanden");
  });

  it("archived select keeps nothing when not confirmed", () => {
    vi.stubGlobal("confirm", () => false);
    emit("picker:select", { name: "X", archived: "1" });
    expect($("training-restore").value).toBe("");
    expect($("training-hint").textContent).toBe("");
  });

  it("archived select sets restore when confirmed", () => {
    vi.stubGlobal("confirm", () => true);
    emit("picker:select", { name: "X", archived: "1" });
    expect($("training-restore").value).toBe("1");
  });

  it("create sets title and offers similar entry", () => {
    (window as any).__trainingSimilar = [{ id: "s1", name: "Ähnlich", organizer: "DRK" }];
    $("pi").value = "Neu Titel";
    emit("picker:create");
    expect($("training-title").value).toBe("Neu Titel");
    expect($("training-hint").textContent).toContain("Ähnlich: Ähnlich");
    $("training-hint").querySelector("button")!.click();
    expect($("tid").value).toBe("s1");
    expect($("org").value).toBe("DRK");
    expect($("training-title").value).toBe("");
  });

  it("clear resets", () => {
    emit("picker:select", { name: "X", organizer: "THW" });
    emit("picker:clear");
    expect($("org").value).toBe("");
    expect($("training-hint").textContent).toBe("");
  });

  it("submit takes typed text as new title, blocks when empty", () => {
    const f = $("f") as unknown as HTMLFormElement;
    $("pi").value = "Typed";
    expect(f.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))).toBe(true);
    expect($("training-title").value).toBe("Typed");
    $("training-title").value = "";
    $("pi").value = "";
    $("pi").reportValidity = () => true;
    expect(f.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))).toBe(false);
  });
});
