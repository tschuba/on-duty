import type { Context } from "hono";
import type { Child } from "hono/jsx";
import { Layout } from "../components/layout.js";
import { FormActions, PageHeader } from "../components/page-header.js";
import { OverlayCancel, OverlayContent } from "../components/overlay.js";
import { isOverlayRequest } from "./overlay-response.js";

// Neues-Formular-Route: Fragment im Overlay (htmx) oder Vollseite (direkter Aufruf, Reload, neuer Tab).
// 422 bei Fehlern, in beiden Darstellungen.
export function overlayOrPage(
  c: Context,
  opts: {
    title: string;
    action: string;
    submit: string;
    backHref: string;
    children: Child;
    error?: string;
    status?: 200 | 404 | 422;
    /** Validierter Rücksprungpfad des Aufrufers: Zurück-Link der Vollseite lautet dann neutral „Zurück“. */
    returnTo?: string;
  },
) {
  const { title, action, submit, backHref, children, error, status = 200, returnTo } = opts;
  if (isOverlayRequest(c))
    return c.html(
      <OverlayContent
        size="compact"
        title={title}
        error={error}
        formProps={{ method: "post", action, "hx-post": action, "hx-swap": "none" }}
        actions={
          <>
            <OverlayCancel />
            <button type="submit" class="btn btn-primary">
              {submit}
            </button>
          </>
        }
      >
        {children}
      </OverlayContent>,
      status,
    );
  return c.html(
    <Layout title={title} user={c.get("user")!}>
      <div class="max-w-2xl mx-auto">
        <PageHeader
          title={title}
          backHref={backHref}
          returnTo={returnTo}
          actions={<FormActions formId="overlay-form" cancelHref={backHref} />}
        />
        {error && (
          <div class="alert alert-error mb-4" role="alert">
            {error}
          </div>
        )}
        <form id="overlay-form" method="post" action={action} class="flex flex-col gap-3">
          {children}
        </form>
      </div>
    </Layout>,
    status,
  );
}
