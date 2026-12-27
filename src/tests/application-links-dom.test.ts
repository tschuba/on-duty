// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const I18N = {
  copied: "Kopiert",
  labels: {
    active: { start: "Aktiv ab", end: "Aktiv bis" },
    inactive: { start: "Inaktiv ab", end: "Inaktiv bis" },
  },
  status: {
    active: "Aktiv",
    inactive: "Inaktiv",
    activeFrom: "Aktiv ab {date}",
    activeUntil: "Aktiv bis {date}",
    activeRange: "Aktiv {start} bis {end}",
    inactiveFrom: "Inaktiv ab {date}",
    inactiveUntil: "Inaktiv bis {date}",
    inactiveRange: "Inaktiv {start} bis {end}",
  },
};
const DOM = `<script type="application/json" data-app-form-i18n>${JSON.stringify(I18N)}</script>
<button class="apply-link-copy" data-url="https://x/apply">c</button>
<dialog id="d"><form class="form-settings-form">
<input type="checkbox" name="status" value="active" checked>
<div class="form-start"><label><span>?</span><input type="date" name="startDate"></label></div>
<div class="form-end"><label><span>?</span><input type="date" name="endDate"></label></div>
<p class="form-status-preview"></p></form></dialog>`;
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s) as T;
const type = (name: string, v: string) => {
  const i = $<HTMLInputElement>(`input[name=${name}]`);
  i.value = v;
  i.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("application links", () => {
  beforeEach(async () => {
    document.body.innerHTML = DOM;
    vi.resetModules();
    delete (window as unknown as { __appLinksBound?: boolean }).__appLinksBound;
    await import("../browser/application-links.js");
  });

  it("renders the status preview and labels from the JSON block", () => {
    expect($(".form-status-preview").textContent).toBe("Aktiv");
    expect($(".form-start label > span").textContent).toBe("Aktiv ab");
    type("startDate", "2026-09-01");
    expect($(".form-status-preview").textContent).toBe("Aktiv ab 01.09.2026");
    type("endDate", "2026-10-02");
    expect($(".form-status-preview").textContent).toBe("Aktiv 01.09.2026 bis 02.10.2026");
    const s = $<HTMLInputElement>("input[name=status]");
    s.checked = false;
    s.dispatchEvent(new Event("change", { bubbles: true }));
    expect($(".form-end label > span").textContent).toBe("Inaktiv bis");
    expect($(".form-status-preview").textContent).toBe("Inaktiv 01.09.2026 bis 02.10.2026");
  });

  it("copy button writes the url and shows a toast", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const toast = vi.fn();
    document.body.addEventListener("showToast", (e) => toast((e as CustomEvent).detail));
    $(".apply-link-copy").click();
    expect(writeText).toHaveBeenCalledWith("https://x/apply");
    await Promise.resolve();
    await Promise.resolve();
    expect(toast).toHaveBeenCalledWith({ message: "Kopiert", type: "info" });
  });
});
