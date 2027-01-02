import { t } from "../i18n/index.js";
import { Icon } from "./icon.js";

/** Ergebnis einer Schnell-Antwort: Bestätigung oder Hinweis, dass die Antwort nicht mehr möglich war. */
export type RsvpInlineOutcome = "yes" | "no" | "failed";

// Antwort-Buttons direkt in der Startseiten-Zeile. HTMX ersetzt das Formular durch `RsvpInlineResult`
// (normales Formular als Rückfall ohne JS, dann leitet der Endpunkt auf die Terminliste).
export function RsvpInline({ eventId }: { eventId: string }) {
  return (
    <form
      method="post"
      action={`/events/${eventId}/rsvp/quick`}
      hx-post={`/events/${eventId}/rsvp/quick`}
      hx-target="this"
      hx-swap="outerHTML"
      class="inline-flex join shrink-0"
    >
      <button
        name="status"
        value="yes"
        class="btn btn-xs join-item ms-0! rsvp-yes pointer-coarse:min-h-11"
      >
        <Icon name="icon-[tabler--check]" class="h-4 w-4" />
        {t("events.rsvp.yes")}
      </button>
      <button
        name="status"
        value="no"
        class="btn btn-xs join-item ms-0! rsvp-no pointer-coarse:min-h-11"
      >
        <Icon name="icon-[tabler--x]" class="h-4 w-4" />
        {t("events.rsvp.no")}
      </button>
    </form>
  );
}

export function RsvpInlineResult({ outcome }: { outcome: RsvpInlineOutcome }) {
  if (outcome === "failed")
    return <span class="badge badge-warning shrink-0">{t("home.own.rsvp.failed")}</span>;
  return (
    <span
      class={`badge shrink-0 ${outcome === "yes" ? "badge-success" : "badge-ghost"}`}
      role="status"
    >
      {t(outcome === "yes" ? "events.rsvp.mineYes" : "events.rsvp.mineNo")}
    </span>
  );
}
