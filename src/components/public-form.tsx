import { Icon, type IconName } from "./icon.js";
import { t } from "../i18n/index.js";
import { env } from "../env.js";
import { capEnabled } from "../lib/cap.js";
import { loadOrgConfig, privacyMode, isImpressumComplete } from "../lib/org-config.js";

export function Honeypot() {
  return (
    <div style="position:absolute;left:-9999px" aria-hidden="true">
      <label>
        Website
        <input type="text" name="website" tabindex={-1} autocomplete="off" />
      </label>
    </div>
  );
}

// Cap-Captcha-Widget (Token landet im Feld `cap-token`); entfällt ohne Konfiguration.
// Jedes Absenden lädt die Seite neu, daher liefert das Widget automatisch ein frisches Token.
export function CapWidget({ error }: { error?: string }) {
  if (!capEnabled()) return <></>;
  // Widget-Farben aus dem daisyUI-Theme; Breite füllt das Formular.
  const style =
    "display:block;--cap-widget-width:100%;--cap-background:var(--color-base-100);--cap-border-color:var(--color-base-300);--cap-border-radius:var(--radius-field);--cap-color:var(--color-base-content);--cap-focus-ring:var(--color-primary)";
  return (
    <fieldset class="fieldset p-0" id="cap-field">
      <legend class="fieldset-legend">
        {t("cap.label")}
        <span class="text-error ml-1">*</span>
      </legend>
      <script
        dangerouslySetInnerHTML={{
          __html: `window.CAP_CUSTOM_WASM_URL="/js/cap/cap_wasm_bg.wasm";window.CAP_CUSTOM_HASHWX_URL="/js/cap/hashwx.wasm";`,
        }}
      />
      <script src="/js/cap/cap.min.js" />
      <cap-widget
        data-cap-api-endpoint={env.CAP_API_ENDPOINT}
        data-cap-lang={t("cap.lang")}
        style={style}
      />
      <p
        id="cap-msg"
        class={`label text-xs whitespace-normal ${error ? "text-error" : "opacity-70"}`}
        role={error ? "alert" : undefined}
      >
        {error ?? t("cap.hint")}
      </p>
      <noscript>
        <p class="text-sm text-error">{t("cap.noscript")}</p>
      </noscript>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){var f=document.getElementById("cap-field").closest("form");f.addEventListener("submit",function(e){var i=f.querySelector('input[name="cap-token"]');if(i&&i.value)return;e.preventDefault();var m=document.getElementById("cap-msg");m.textContent=${JSON.stringify(t("cap.error.pending")).replace(/</g, "\\u003c")};m.className="label text-xs whitespace-normal text-error";document.getElementById("cap-field").scrollIntoView({block:"center"})})})();`,
        }}
      />
    </fieldset>
  );
}

// Hinweistext im Formular; der Link zur Datenschutzerklärung steht im PublicFooter.
export function PrivacyNotice() {
  return <p class="text-xs opacity-60 mt-2">{t("apply.form.privacyNoticeText")}</p>;
}

// "Kontakt zum Verein": leere Felder entfallen, ohne jede Angabe entfällt der Baustein.
// `hint` erklärt den Anlass (z. B. Stornierung) über den Kontaktdaten, `subject`/`body` füllen Betreff und Text der Mail vor.
export async function ContactFooter({
  hint,
  subject,
  body,
}: {
  hint?: string;
  subject?: string;
  body?: string;
} = {}) {
  const c = await loadOrgConfig();
  const address = [
    [c.orgStreet, c.orgHouseNumber].filter(Boolean).join(" "),
    [c.orgZip, c.orgCity].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  if (!c.orgContactEmail && !c.orgContactPhone && !address) return <></>;
  const row = (icon: IconName, content: unknown) => (
    <p class="flex items-center gap-2 pl-4">
      <Icon name={icon} class="size-4 shrink-0" />
      <span>{content}</span>
    </p>
  );
  return (
    <div class="mt-8 text-sm opacity-70 space-y-1">
      <p class="font-semibold">{t("contact.title")}</p>
      {hint && <p>{hint}</p>}
      {c.orgName && <p class="pl-4">{c.orgName}</p>}
      {address && row("icon-[tabler--map-pin]", address)}
      {c.orgContactPhone &&
        row(
          "icon-[tabler--phone]",
          <a class="link" href={`tel:${c.orgContactPhone}`}>
            {c.orgContactPhone}
          </a>,
        )}
      {c.orgContactEmail &&
        row(
          "icon-[tabler--mail]",
          <a
            class="link"
            href={`mailto:${c.orgContactEmail}${[
              subject && `subject=${encodeURIComponent(subject)}`,
              body && `body=${encodeURIComponent(body)}`,
            ]
              .filter(Boolean)
              .map((p, i) => (i ? "&" : "?") + p)
              .join("")}`}
          >
            {c.orgContactEmail}
          </a>,
        )}
    </div>
  );
}

export function capError(result: "invalid" | "unavailable"): string {
  return t(result === "invalid" ? "cap.error.invalid" : "cap.error.unavailable");
}

export { clientIp } from "../lib/client-ip.js";

// Linkzeile für alle öffentlichen Seiten; Impressum-Link nur bei vollständigen Angaben, Datenschutz-Link wie in PrivacyNotice.
export async function PublicFooter() {
  const c = await loadOrgConfig();
  const mode = privacyMode(c);
  const privacyHref =
    mode === "text" && c.orgPrivacyText?.trim()
      ? "/datenschutz"
      : mode === "url"
        ? c.orgPrivacyUrl?.trim()
        : undefined;
  const impressum = isImpressumComplete(c);
  if (!impressum && !privacyHref) return <></>;
  return (
    <footer class="mt-8 flex justify-center gap-4 text-xs opacity-60">
      {impressum && (
        <a href="/impressum" target="_blank" rel="noopener" class="link">
          {t("public.footer.impressum")}
        </a>
      )}
      {privacyHref && (
        <a href={privacyHref} class="link" target="_blank" rel="noopener">
          {t("public.footer.privacy")}
        </a>
      )}
    </footer>
  );
}

// Karte um öffentliche Formulare, hebt sie vom Seitenhintergrund ab.
// `compact`: schmaleres Padding unter `md` (Handy), z. B. Kassenformular.
export function FormCard({ children, compact }: { children: unknown; compact?: boolean }) {
  return (
    <div class="card bg-base-200 border border-base-content/15 shadow-sm">
      <div class={`card-body${compact ? " p-4 md:p-6 gap-3 md:gap-4" : ""}`}>
        {children as never}
      </div>
    </div>
  );
}

// Abschnitt mit Überschrift innerhalb eines Formulars.
export function FormSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: unknown;
  children: unknown;
}) {
  return (
    <section class="space-y-4">
      {action ? (
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-lg font-semibold">{title}</h2>
          {action as never}
        </div>
      ) : (
        <h2 class="text-lg font-semibold">{title}</h2>
      )}
      {children as never}
    </section>
  );
}

// Voll breiter Absenden-Button unter dem Formular.
export function SubmitButton({ label }: { label: string }) {
  return (
    <button type="submit" class="btn btn-primary btn-block sm:btn-wide sm:mx-auto sm:flex">
      {label}
    </button>
  );
}
