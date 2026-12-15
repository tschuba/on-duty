// One-shot (compose profile `observability`): imports the dashboards once. Idempotent: an existing dashboard with the
// same title is left alone, so edits made in the UI survive redeploys. Failing here must not block anything else.
import { readFileSync } from "node:fs";

const BASE = process.env.OPENOBSERVE_URL ?? "http://openobserve:5080";
const { OPENOBSERVE_USER: user, OPENOBSERVE_PASSWORD: pass } = process.env;
const FILES =
  process.argv.length > 2
    ? process.argv.slice(2)
    : ["docs/observability/dashboard.json", "docs/observability/usage-dashboard.json"];
const headers = {
  Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`,
  "Content-Type": "application/json",
};

const api = async (method, path, body) => {
  const res = await fetch(`${BASE}/api/default/dashboards${path}`, {
    method,
    headers,
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path || "/"} -> ${res.status} ${await res.text()}`);
  return res.json();
};

let failed = false;
try {
  const { dashboards } = await api("GET", "");
  const titles = new Set((dashboards ?? []).map((d) => (d.v5 ?? d).title));
  for (const file of FILES) {
    try {
      // The export blanks id/owner/created; OpenObserve rejects an empty `created`.
      const dashboard = {
        ...JSON.parse(readFileSync(file, "utf8")),
        created: new Date().toISOString(),
      };
      if (titles.has(dashboard.title))
        console.log(`[openobserve-init] dashboard "${dashboard.title}" exists — nothing to do.`);
      else {
        await api("POST", "", dashboard);
        console.log(`[openobserve-init] dashboard "${dashboard.title}" imported.`);
      }
    } catch (e) {
      failed = true;
      console.error(
        `[openobserve-init] ${file} failed (import manually via Dashboards → Import):`,
        e.message,
      );
    }
  }
} catch (e) {
  failed = true;
  console.error("[openobserve-init] failed:", e.message);
}
if (failed) process.exit(1);
