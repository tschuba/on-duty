import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import { blockAuthPaths } from "../middleware/block-auth-paths.js";

const app = new Hono();
app.use("/auth/*", blockAuthPaths);
app.all("/auth/*", (c) => c.text("ok"));

describe("blockAuthPaths", () => {
  it.each(["/auth/sign-in/email", "/auth/sign-up/email"])("returns 404 for %s", async (path) => {
    expect((await app.request(path, { method: "POST" })).status).toBe(404);
  });
  it("lets other auth routes through", async () => {
    expect((await app.request("/auth/get-session")).status).toBe(200);
  });
});
