import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";

vi.mock("../env.js", () => ({ env: { OIDC_APP_URL: "https://wache.example.org/" } }));
const { csrfProtection } = await import("../middleware/csrf.js");

const app = new Hono();
app.use("*", csrfProtection);
app.all("*", (c) => c.text("ok"));

const FORM = "application/x-www-form-urlencoded";
const post = (path: string, headers: Record<string, string> = {}, type = FORM) =>
  app.request(path, { method: "POST", headers: { "Content-Type": type, ...headers }, body: "a=1" });

describe("csrfProtection", () => {
  it("erlaubt GET ohne Header", async () => {
    expect((await app.request("/x")).status).toBe(200);
  });
  it("erlaubt Form-POST mit passendem Origin (trailing Slash in der Env egal)", async () => {
    expect((await post("/x", { Origin: "https://wache.example.org" })).status).toBe(200);
  });
  it("erlaubt Form-POST mit Sec-Fetch-Site same-origin", async () => {
    expect((await post("/x", { "Sec-Fetch-Site": "same-origin" })).status).toBe(200);
  });
  it("lehnt fremden Origin ab", async () => {
    expect((await post("/x", { Origin: "https://evil.test" })).status).toBe(403);
    expect((await post("/x", { Origin: "http://wache.example.org" })).status).toBe(403);
  });
  it("lehnt cross-site und fehlende Header ab", async () => {
    expect((await post("/x", { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await post("/x")).status).toBe(403);
  });
  it("lehnt multipart und text/plain ohne Origin ab", async () => {
    expect((await post("/x", {}, "multipart/form-data; boundary=x")).status).toBe(403);
    expect((await post("/x", {}, "text/plain")).status).toBe(403);
  });
  it("prüft JSON nicht (Better Auth, Webhooks)", async () => {
    expect((await post("/auth/sign-in", {}, "application/json")).status).toBe(200);
  });
  it("nimmt /hooks und /api/public/v1 aus", async () => {
    expect((await post("/hooks/zitadel")).status).toBe(200);
    expect((await post("/api/public/v1/events")).status).toBe(200);
    expect((await post("/hooksfoo")).status).toBe(403);
  });
});
