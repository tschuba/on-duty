import { describe, it, expect } from "vitest";
import { slidingWindow } from "../lib/rate-window.js";

describe("slidingWindow", () => {
  it("limits after max hits in the window", () => {
    const w = slidingWindow("t1", 3);
    expect([1, 2, 3, 4].map(() => w.limited("k", 1000))).toEqual([false, false, false, true]);
  });
  it("lets hits expire", () => {
    const w = slidingWindow("t2", 1);
    w.limited("k", 0);
    expect(w.limited("k", 10)).toBe(true);
    expect(w.limited("k", 61_000)).toBe(false);
  });
  it("counts keys independently", () => {
    const w = slidingWindow("t3", 1);
    w.limited("a", 0);
    expect(w.limited("b", 0)).toBe(false);
  });
  it("counts the recent burst of one key", () => {
    const w = slidingWindow("t4", 100);
    for (let i = 0; i < 5; i++) w.limited("k", 10_000);
    w.limited("k", 5_000);
    expect(w.recent("k", 1000, 10_000)).toBe(5);
    expect(w.recent("none", 1000, 10_000)).toBe(0);
  });
  it("sweeps expired keys once per window", () => {
    const w = slidingWindow("t5", 5);
    for (let i = 0; i < 50; i++) w.limited(`k${i}`, 0);
    expect(w.size()).toBe(50);
    w.limited("new", 61_000);
    expect(w.size()).toBe(1);
  });
  it("never exceeds the key cap and drops the oldest live key", () => {
    const w = slidingWindow("t6", 5, 60_000, 100);
    for (let i = 0; i < 250; i++) w.limited(`k${i}`, 1000);
    expect(w.size()).toBe(100);
    expect(w.recent("k0", 60_000, 1000)).toBe(0); // evicted
    expect(w.recent("k249", 60_000, 1000)).toBe(1); // kept
  });
  it("keeps a frequently used key over idle ones", () => {
    const w = slidingWindow("t7", 1000, 60_000, 10);
    w.limited("busy", 1000);
    for (let i = 0; i < 30; i++) {
      w.limited("busy", 1000);
      w.limited(`x${i}`, 1000);
    }
    expect(w.recent("busy", 60_000, 1000)).toBeGreaterThan(1);
  });
});

describe("full map", () => {
  it("does not sweep on every insert when all keys are live", () => {
    const w = slidingWindow("t8", 5, 60_000, 50);
    const t0 = performance.now();
    for (let i = 0; i < 20_000; i++) w.limited(`k${i}`, 1000 + (i % 3)); // same second, all live
    expect(w.size()).toBe(50);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});
