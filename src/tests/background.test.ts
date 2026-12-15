import { describe, it, expect } from "vitest";
import { track, pendingCount, drainBackground } from "../lib/background.js";

describe("background registry", () => {
  it("returns the same promise and forgets it once settled, also on rejection", async () => {
    const p = Promise.reject(new Error("x"));
    expect(track(p)).toBe(p);
    expect(pendingCount()).toBe(1);
    await p.catch(() => {});
    await Promise.resolve();
    expect(pendingCount()).toBe(0);
  });

  it("drain returns 0 at once when nothing runs", async () => {
    expect(await drainBackground(1000)).toBe(0);
  });

  it("drain waits for tasks and reports the rest after the timeout", async () => {
    let done!: () => void;
    track(
      new Promise<void>((r) => {
        done = r;
      }),
    );
    expect(await drainBackground(20)).toBe(1);
    done();
    expect(await drainBackground(1000)).toBe(0);
  });
});
