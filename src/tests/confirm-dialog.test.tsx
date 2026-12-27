import { describe, expect, it } from "vitest";

process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";
const { ConfirmDialog } = await import("../components/confirm-dialog.js");
const { OverlayCancel, OverlayContent } = await import("../components/overlay.js");

const render = async (node: unknown) =>
  String(await (node as { toString(): string | Promise<string> }).toString());

describe("ConfirmDialog", () => {
  it("rendert compact-Overlay mit Formular-Ziel, Abbrechen und Bestätigen", async () => {
    const html = await render(
      <ConfirmDialog
        id="unlink-u1"
        action="/admin/users/u1/unlink"
        title="Verknüpfung lösen"
        body="Wirklich?"
        confirmLabel="Lösen"
        tone="error"
      />,
    );
    expect(html).toContain('id="unlink-u1"');
    expect(html).toContain("data-overlay");
    expect(html).toContain('data-size="compact"');
    expect(html).toContain('method="post"');
    expect(html).toContain('action="/admin/users/u1/unlink"');
    expect(html).toContain("Wirklich?");
    expect(html).toContain("btn-error");
    expect(html).toContain("data-overlay-close");
    expect(html).toContain('type="submit"');
    expect(html).toContain("stopPropagation");
  });

  it("nimmt Felder als children ins Formular auf (Jahr wieder öffnen)", async () => {
    const html = await render(
      <ConfirmDialog
        id="cash-reopen"
        action="/cash/year/y1/reopen"
        title="Jahr öffnen"
        confirmLabel="Öffnen"
      >
        <input type="text" name="reason" required />
      </ConfirmDialog>,
    );
    expect(html).toContain('action="/cash/year/y1/reopen"');
    expect(html.indexOf("<form")).toBeLessThan(html.indexOf('name="reason"'));
    expect(html.indexOf('name="reason"')).toBeLessThan(html.indexOf('type="submit"'));
    expect(html).toContain("btn-primary");
  });

  it("Leihanfrage ablehnen: Textfeld im Formular, Ziel mit returnTo", async () => {
    const html = await render(
      <ConfirmDialog
        id="reject-modal"
        action="/inventory/requests/r1/reject?returnTo=%2Fx"
        title="Ablehnen"
        confirmLabel="Ablehnen"
        tone="error"
      >
        <textarea name="rejectedReason" />
      </ConfirmDialog>,
    );
    expect(html).toContain("/inventory/requests/r1/reject?returnTo=%2Fx");
    expect(html).toContain('name="rejectedReason"');
    expect(html).toContain("btn-error");
  });
});

describe("OverlayContent", () => {
  it("full ist Standard, Aktionsleiste liegt im Formular", async () => {
    const html = await render(
      <OverlayContent
        title="T"
        formProps={{ method: "post", action: "/a" }}
        actions={<OverlayCancel />}
      >
        <p>x</p>
      </OverlayContent>,
    );
    expect(html).toContain('data-size="full"');
    expect(html).toContain('action="/a"');
    expect(html).toContain("data-overlay-close");
  });
});
