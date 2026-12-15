import { describe, expect, it } from "vitest";

process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

const { renderGroups } = await import("../routes/search.js");
const render = async (n: unknown) =>
  String(await (n as { toString(): Promise<string> | string }).toString());

describe("global search hits", () => {
  it("detail hits remember the page the search started on (data-return); menu and create hits do not", async () => {
    const html = await render(
      renderGroups([
        {
          label: "Mitglieder",
          hits: [
            { title: "Anna Bauer", href: "/members/m1", ret: true, icon: "icon-[tabler--users]" },
          ],
        },
        {
          label: "Menü",
          hits: [{ title: "Spenden", href: "/donations", icon: "icon-[tabler--coin]" }],
        },
      ]),
    );
    const anchors = html.match(/<a [^>]*>/g) ?? [];
    expect(anchors.find((a) => a.includes('href="/members/m1"'))).toContain("data-return");
    expect(anchors.find((a) => a.includes('href="/donations"'))).not.toContain("data-return");
  });
});
