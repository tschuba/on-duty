import { beforeEach, describe, expect, it, vi } from "vitest";

type Handler = () => void;
let button: any;
let control: any;
let addTo: ReturnType<typeof vi.fn<(m: unknown) => void>>;
const disableClickPropagation = vi.fn();

beforeEach(() => {
  vi.resetModules();
  button = { addEventListener: vi.fn() };
  addTo = vi.fn<(m: unknown) => void>();
  disableClickPropagation.mockClear();
  vi.doMock("leaflet", () => {
    const L: any = {
      Control: {
        extend: (def: any) =>
          function (this: any, opts: any) {
            this.opts = opts;
            this.addTo = (m: unknown) => {
              addTo(m);
              control = def.onAdd();
            };
          },
      },
      DomUtil: { create: vi.fn(() => button) },
      DomEvent: { disableClickPropagation },
    };
    return { default: L };
  });
});

describe("addResetViewControl", () => {
  it("adds a labelled button to the map and calls reset on click", async () => {
    const { addResetViewControl } = await import("../browser/reset-view-control.js");
    const map = {} as any;
    const reset = vi.fn();
    addResetViewControl(map, "Reset", reset);
    expect(addTo).toHaveBeenCalledWith(map);
    expect(control).toBe(button);
    expect(button.type).toBe("button");
    expect(button.title).toBe("Reset");
    expect(button.ariaLabel).toBe("Reset");
    expect(button.innerHTML).toContain("<svg");
    expect(disableClickPropagation).toHaveBeenCalledWith(button);
    const click = button.addEventListener.mock.calls[0][1] as Handler;
    expect(button.addEventListener.mock.calls[0][0]).toBe("click");
    click();
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
