import { beforeEach, describe, expect, it, vi } from "vitest";

let map: any;
let resetView: () => void;

beforeEach(() => {
  vi.resetModules();
  map = { setView: vi.fn(() => map) };
  vi.doMock("../browser/reset-view-control.js", () => ({
    addResetViewControl: (_m: unknown, label: string, fn: () => void) => {
      expect(label).toBe("Reset");
      resetView = fn;
    },
  }));
  vi.doMock("../browser/pin.js", () => ({ pin: vi.fn(() => ({ pin: true })) }));
  vi.doMock("leaflet", () => ({
    default: {
      map: vi.fn(() => map),
      tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
      marker: vi.fn(() => ({ addTo: vi.fn() })),
    },
  }));
  vi.stubGlobal("document", {
    getElementById: () => ({
      dataset: { lat: "1.5", lng: "2.5", resetLabel: "Reset", attribution: "© OSM" },
    }),
  });
});

describe("browser location view", () => {
  it("centres on the marker and reset returns to it", async () => {
    await import("../browser/location-view.js");
    expect(map.setView).toHaveBeenCalledWith([1.5, 2.5], 17);
    map.setView.mockClear();
    resetView();
    expect(map.setView).toHaveBeenCalledWith([1.5, 2.5], 17);
  });
});
