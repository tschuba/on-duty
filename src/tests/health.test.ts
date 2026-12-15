import { describe, it, expect, vi, beforeEach } from "vitest";

const execute = vi.fn();
vi.mock("../db/index.js", () => ({ db: { execute: (q: unknown) => execute(q) } }));
const { healthRoutes, withTimeout } = await import("../routes/health.js");

const app = new (await import("hono")).Hono();
app.use("*", async (c, next) => {
  (c as unknown as { set(k: string, v: unknown): void }).set("log", { error: vi.fn() });
  await next();
});
app.route("/", healthRoutes);

beforeEach(() => {
  execute.mockReset();
});

describe("GET /health", () => {
  it("answers ok when the database responds", async () => {
    execute.mockImplementation(() => Promise.resolve([]));
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
  });

  it("answers 503 when the database fails", async () => {
    execute.mockImplementation(() => Promise.reject(new Error("down")));
    expect((await app.request("/health")).status).toBe(503);
  });

  it("answers 503 instead of hanging when the database does not answer", async () => {
    execute.mockImplementation(() => new Promise(() => {}));
    const t0 = Date.now();
    const res = await app.request("/health");
    expect(res.status).toBe(503);
    expect(Date.now() - t0).toBeLessThan(4000);
  });
});

describe("withTimeout", () => {
  it("passes the value through", async () =>
    expect(await withTimeout(Promise.resolve(7), 50)).toBe(7));
  it("rejects after the limit", async () => {
    await expect(withTimeout(new Promise(() => {}), 10)).rejects.toThrow("timed out after 10 ms");
  });
});
