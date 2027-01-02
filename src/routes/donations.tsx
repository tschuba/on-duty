import { ConfirmDialog } from "../components/confirm-dialog.js";
import { Hono } from "hono";
import { RowLink, rowClick } from "../components/row-link.js";
import { Address } from "../components/address.js";
import { eq } from "drizzle-orm";
import { bodyLimit } from "hono/body-limit";
import {
  MAX_RECEIPT_BYTES,
  RECEIPT_EXT,
  detectReceiptType,
  readReceiptFile,
  removeReceiptFile,
  writeReceiptFile,
} from "../lib/receipt-files.js";
import { logger } from "../lib/logger.js";
import { Field, ViewField, ViewGrid } from "../components/field.js";
import { toCurrency } from "n2words/de-DE";
import { db } from "../db/index.js";
import { persons, donors, donations, donationReceiptFiles, users } from "../db/schema/index.js";
import { Section } from "../components/section.js";
import { Icon } from "../components/icon.js";
import type { IconName } from "../components/icon.js";
import {
  ActionContent,
  DetailActions,
  FormActions,
  HeaderAction,
  PageHeader,
} from "../components/page-header.js";
import { readableMemberIds } from "../lib/member-scope.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { ClickToEditHint, Layout } from "../components/layout.js";
import { t } from "../i18n/index.js";
import { Overlay } from "../components/overlay.js";
import { overlayTrigger } from "../lib/overlay-response.js";
import { setFlash } from "../lib/flash.js";
import {
  loadOrgConfig,
  isOrgConfigCompleteForReceipts,
  missingReceiptFields,
  canReadOrgTab,
  ORG_TABS,
  type OrgTab,
} from "../lib/org-config.js";
import { MemberMark, MemberLink } from "../components/member-mark.js";
import { returnToOf, withReturnTo } from "../lib/return-to.js";
import { QuickRangeFilter } from "../components/quick-range-filter.js";
import { parseRange, rangeParams, rangePresets, todayStr } from "../lib/quick-range.js";
import { buildListUrl, parseMulti, parsePagination, PAGE_SIZE_OPTIONS } from "../lib/list-query.js";
import { StatCard, StatGrid } from "../components/stat-card.js";
import { StatsBar, SummaryBadge } from "../components/stats-bar.js";
import { TitleSwitch, type TitleSwitchItem } from "../components/title-switch.js";
import { Pager } from "../components/pager.js";
import { FilterDialog, navFilterLabels } from "../components/filter-dialog.js";
import { PageSearch } from "../components/page-search.js";
import { SortIcon, ariaSort } from "./members.js";
import {
  nextReceiptStatus,
  recipientName,
  summarizeDonations,
  summarizeDonors,
  type DonationSummary,
  type DonorSortKey,
  type ReceiptAction,
} from "../lib/donations.js";
import { formatDate } from "../lib/format.js";
import { trimmed } from "../lib/forms.js";
import {
  todayStr as cashToday,
  donationEntries,
  hasCash,
  listYears,
  suggestDonationDate,
} from "../lib/cash.js";
import {
  DonorPickerFields,
  duplicatePersonError,
  getOrCreateDonor,
  parseDonorPersonFields,
} from "./donors.js";

// Names the missing fields and links only to org tabs the viewer may read.
function OrgIncompleteAlert({
  config,
  perms,
}: {
  config: Record<string, string>;
  perms: Set<string>;
}) {
  const missing = missingReceiptFields(config);
  const tabs = (["master", "tax"] as OrgTab[]).filter((tab) => missing[tab].length > 0);
  const linkable = tabs.filter((tab) => canReadOrgTab(perms, tab));
  return (
    <div class="alert alert-warning mb-4">
      <div>
        <h3 class="font-bold">{t("donations.receipt.blockedTitle")}</h3>
        <p>{t("donations.receipt.blockedBody")}</p>
        <p>
          {t("donations.receipt.blockedMissing")}{" "}
          {tabs
            .flatMap((tab) => missing[tab])
            .map((k) => t(`admin.orgConfig.field.${k}` as never))
            .join(", ")}
        </p>
        {linkable.length === 0 ? (
          <p>{t("donations.receipt.blockedContactAdmin")}</p>
        ) : (
          linkable.map((tab) => (
            <a href={`/organisation#${ORG_TABS[tab].path}`} class="link mr-4">
              {t(`organisation.tabs.${tab}` as never)} →
            </a>
          ))
        )}
      </div>
    </div>
  );
}

// Status changes only here (detail area); offers only transitions valid from the current status.
function ReceiptStatusButtons({ d, returnTo }: { d: DonationRow; returnTo?: string }) {
  const actions: {
    action: ReceiptAction;
    icon: IconName;
    label: string;
    hint: string;
    confirm?: string;
  }[] = [
    {
      action: "markNotRequired",
      icon: "icon-[tabler--ban]",
      label: t("donations.receiptStatus.markNotRequired"),
      hint: t("donations.receiptStatus.markNotRequiredHint"),
    },
    {
      action: "reopen",
      icon: "icon-[tabler--arrow-back-up]",
      label: t("donations.receiptStatus.reopen"),
      hint: t("donations.receiptStatus.reopenHint"),
    },
    {
      action: "revoke",
      icon: "icon-[tabler--x]",
      label: t("donations.receiptStatus.revoke"),
      hint: t("donations.receiptStatus.revokeHint"),
      confirm: t("donations.receiptStatus.revokeConfirm"),
    },
  ];
  return (
    <>
      {actions
        .filter((a) => nextReceiptStatus(d.receiptStatus, a.action))
        .map((a) => (
          <form
            method="post"
            action={withReturnTo(`/donations/${d.id}/receipt-status`, returnTo)}
            onsubmit={a.confirm ? `return confirm(${JSON.stringify(a.confirm)})` : undefined}
          >
            <input type="hidden" name="action" value={a.action} />
            <button
              type="submit"
              class="btn btn-outline btn-sm"
              title={a.hint}
              aria-label={a.label}
            >
              <ActionContent icon={a.icon} label={a.label} />
            </button>
          </form>
        ))}
    </>
  );
}

// Standalone variant with its own label (edit page; detail page when no section is shown).
function ReceiptStatusActions({
  d,
  canIssue,
  returnTo,
}: {
  d: DonationRow;
  canIssue: boolean;
  returnTo?: string;
}) {
  if (
    !canIssue ||
    !(["markNotRequired", "reopen", "revoke"] as ReceiptAction[]).some((a) =>
      nextReceiptStatus(d.receiptStatus, a),
    )
  )
    return null;
  return (
    <div class="flex flex-wrap items-center gap-2 max-w-xl mb-4">
      <span class="font-semibold">{t("donations.receiptStatus.heading")}:</span>
      <ReceiptStatusButtons d={d} returnTo={returnTo} />
    </div>
  );
}

export const donationRoutes = new Hono<{ Variables: Variables }>();

// ── Types ────────────────────────────────────────────────────────────────────

type Person = typeof persons.$inferSelect;
type DonorRow = typeof donors.$inferSelect;
type DonationRow = typeof donations.$inferSelect;
type Issuer = typeof users.$inferSelect;
type DonationWithDonor = DonationRow & {
  donor: DonorRow & { person: Person & { member: { id: string } | null } };
  issuer: Issuer | null;
};

type ReceiptFile = typeof donationReceiptFiles.$inferSelect;

type DonationType = "cash" | "transfer";

// ── Helpers ──────────────────────────────────────────────────────────────────
function formatAmount(amount: string | number): string {
  return `${Number(amount).toLocaleString("de-DE", { minimumFractionDigits: 2 })} €`;
}

// Local date components, not toISOString() — avoids the timezone-shift bug
// already fixed once in lib/status.ts's age() helper.
function formatDateObj(d: Date): string {
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${day}.${month}.${d.getFullYear()}`;
}

function xmlEscape(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function xmlEl(id: string, value: string): string {
  return `      <element id="${id}">${xmlEscape(value)}</element>`;
}

const UMLAUTS: Record<string, string> = {
  ä: "ae",
  ö: "oe",
  ü: "ue",
  ß: "ss",
  Ä: "Ae",
  Ö: "Oe",
  Ü: "Ue",
};

function receiptFilename(d: DonationWithDonor, ext = "xml"): string {
  const slug = (s: string) =>
    s
      .replace(/[äöüßÄÖÜ]/g, (c) => UMLAUTS[c])
      .replace(/\s+/g, "_")
      .replace(/[^a-zA-Z0-9_-]/g, "");
  const p = d.donor.person;
  const who = p.companyName ? slug(p.companyName) : `${slug(p.lastName)}_${slug(p.firstName)}`;
  return `Zuwendungsbestaetigung_${who}_${d.date}_${d.id.slice(0, 8)}.${ext}`;
}

// Builds the FFW xml-data import file for the official Muster 034122 form
// (https://www.formulare-bfinv.de). Field IDs and the k1-k5/Finanzamt-block
// meaning were reverse-engineered against the live FMS, see the backlog doc's
// "Nachtrag 2026-09-29 (Fortsetzung)" section. Always uses the Freistellungsbescheid
// branch (k3) — the alternative §60a-AO branch (k4) is unused, org-config only
// models the Freistellungsbescheid fields.
function buildReceiptXml(d: DonationWithDonor, config: Record<string, string>): string {
  const aussteller = [
    config.orgName,
    `${config.orgStreet} ${config.orgHouseNumber}`,
    `${config.orgZip} ${config.orgCity}`,
  ].join("\n");
  const p = d.donor.person;
  const name = [recipientName(p), `${p.street} ${p.houseNumber}`, `${p.zip} ${p.city}`].join("\n");
  const wert = Number(d.amount).toFixed(2).replace(".", ",");
  const amountWords = toCurrency(Number(d.amount));
  const wert2 = amountWords.charAt(0).toUpperCase() + amountWords.slice(1);
  const datum = `${formatDate(d.date)} 00:00:00`;
  const datum2 = `${formatDate(config.taxExemptionDate)} 00:00:00`;
  const ortDatum = `${config.orgCity}, ${formatDateObj(d.receiptIssuedAt ?? new Date())}`;
  const zeitraum =
    config.taxAssessmentPeriodFrom === config.taxAssessmentPeriodTo
      ? config.taxAssessmentPeriodFrom
      : `${config.taxAssessmentPeriodFrom} bis ${config.taxAssessmentPeriodTo}`;

  const elements = [
    xmlEl("aussteller", aussteller),
    xmlEl("name", name),
    xmlEl("wert", wert),
    xmlEl("wert2", wert2),
    xmlEl("datum", datum),
    xmlEl("k1", "false"),
    xmlEl("k2", "true"),
    xmlEl("k3", "true"),
    xmlEl("zwecke2b", config.charitablePurpose),
    xmlEl("finamt", config.taxOffice),
    xmlEl("stnr", config.taxExemptionNumber),
    xmlEl("datum2", datum2),
    xmlEl("zeitraum", zeitraum),
    xmlEl("k4", "false"),
    xmlEl("k5", "true"),
    xmlEl("ort_datum", ortDatum),
  ].join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>\n<xml-data xmlns="http://www.lucom.com/ffw/xml-data-1.0.xsd">\n  <form>catalog://Steuerformulare/gemein/034122</form>\n  <instance>\n    <datarow>\n${elements}\n    </datarow>\n  </instance>\n</xml-data>\n`;
}

const TYPE_LABELS: Record<DonationType, string> = {
  cash: t("donations.form.typeCash"),
  transfer: t("donations.form.typeTransfer"),
};
const typeLabel = (ty: DonationType | null) => (ty ? TYPE_LABELS[ty] : "–");

async function fetchDonations(): Promise<DonationWithDonor[]> {
  return db.query.donations.findMany({
    with: { donor: { with: { person: { with: { member: true } } } }, issuer: true },
  }) as Promise<DonationWithDonor[]>;
}

async function fetchDonation(id: string): Promise<DonationWithDonor | undefined> {
  return db.query.donations.findFirst({
    where: eq(donations.id, id),
    with: { donor: { with: { person: { with: { member: true } } } }, issuer: true },
  }) as Promise<DonationWithDonor | undefined>;
}

type DonationFieldValues = { amount: string; date: string; type: string; purpose: string };

function parseDonationFields(body: Record<string, any>): {
  values: DonationFieldValues;
  errors: Record<string, string>;
} {
  const values: DonationFieldValues = {
    amount: trimmed(body, "amount"),
    date: trimmed(body, "date"),
    type: trimmed(body, "type"),
    purpose: trimmed(body, "purpose"),
  };
  const errors: Record<string, string> = {};
  const amountNum = Number(values.amount.replace(",", "."));
  if (!values.amount || !Number.isFinite(amountNum) || amountNum <= 0)
    errors.amount = t("common.required");
  if (!values.date) errors.date = t("common.required");
  if (values.type && values.type !== "cash" && values.type !== "transfer")
    errors.type = t("common.required");
  return { values, errors };
}

function DonationFormFields({
  values,
  errors,
  showTodayButton,
}: {
  values?: Partial<DonationFieldValues>;
  errors?: Record<string, string>;
  showTodayButton?: boolean;
}) {
  return (
    <>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("donations.form.amount")} required>
          <input
            type="text"
            inputmode="decimal"
            name="amount"
            value={values?.amount ?? ""}
            class={`input w-full${errors?.amount ? " input-error" : ""}`}
            placeholder={t("donations.form.amount")}
          />
          {errors?.amount && <span class="text-error text-sm mt-1">{errors.amount}</span>}
        </Field>
        <Field label={t("donations.form.date")} required>
          <div class="join w-full">
            <input
              type="date"
              name="date"
              value={values?.date ?? ""}
              class={`input join-item w-full${errors?.date ? " input-error" : ""}`}
            />
            {showTodayButton && (
              <button
                type="button"
                class="btn btn-outline join-item"
                onclick="const d=new Date();this.previousElementSibling.value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')"
              >
                {t("common.today")}
              </button>
            )}
          </div>
          {errors?.date && <span class="text-error text-sm mt-1">{errors.date}</span>}
        </Field>
      </div>
      <Field label={t("donations.form.type")} floating={false}>
        <div class={`join w-full${errors?.type ? " border border-error rounded-lg" : ""}`}>
          <label class="join-item btn flex-1 has-[:checked]:btn-primary">
            <input type="radio" name="type" value="" checked={!values?.type} class="hidden" />
            {t("donations.form.typeNone")}
          </label>
          <label class="join-item btn flex-1 has-[:checked]:btn-primary">
            <input
              type="radio"
              name="type"
              value="cash"
              checked={values?.type === "cash"}
              class="hidden"
            />
            {t("donations.form.typeCash")}
          </label>
          <label class="join-item btn flex-1 has-[:checked]:btn-primary">
            <input
              type="radio"
              name="type"
              value="transfer"
              checked={values?.type === "transfer"}
              class="hidden"
            />
            {t("donations.form.typeTransfer")}
          </label>
        </div>
        {errors?.type && <span class="text-error text-sm mt-1">{errors.type}</span>}
      </Field>
      <Field label={t("donations.form.purpose")}>
        <input
          type="text"
          name="purpose"
          value={values?.purpose ?? ""}
          class="input w-full"
          placeholder={t("donations.form.purpose")}
        />
      </Field>
    </>
  );
}

const fileSize = (n: number) =>
  n >= 1024 * 1024
    ? `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`;

// Attached file as a card: type icon, name, size/date, "view" and (edit page) "remove".
function ReceiptFileCard({
  d,
  file,
  editable,
  returnTo,
}: {
  d: DonationRow;
  file: ReceiptFile;
  editable?: boolean;
  returnTo?: string;
}) {
  const pdf = file.contentType === "application/pdf";
  return (
    <div class="flex flex-wrap items-center gap-3 rounded-box border border-base-300 p-3">
      <Icon
        name={pdf ? "icon-[tabler--file-type-pdf]" : "icon-[tabler--photo]"}
        class="h-8 w-8 shrink-0 text-primary"
      />
      <div class="min-w-0 flex-1">
        <div class="font-medium">
          {t("donations.file.name")}
          {RECEIPT_EXT[file.contentType]}
        </div>
        <div class="text-sm opacity-70">
          {t("donations.file.info", {
            size: fileSize(file.size),
            date: formatDateObj(file.uploadedAt),
          })}
        </div>
      </div>
      <a href={`/donations/${d.id}/receipt-file`} target="_blank" class="btn btn-outline btn-sm">
        <ActionContent icon="icon-[tabler--eye]" label={t("donations.file.download")} />
      </a>
      {editable && (
        <form
          method="post"
          action={withReturnTo(`/donations/${d.id}/receipt-file/delete`, returnTo)}
          onsubmit={`return confirm(${JSON.stringify(t("donations.file.removeConfirm"))})`}
        >
          <button type="submit" class="btn btn-outline btn-error btn-sm">
            <ActionContent icon="icon-[tabler--trash]" label={t("donations.file.remove")} />
          </button>
        </form>
      )}
    </div>
  );
}

// Detail page: read-only view of the attachment, with a pointer to the edit page when empty.
function ReceiptFileSection({
  d,
  file,
  canEdit,
  returnTo,
}: {
  d: DonationRow;
  file?: ReceiptFile;
  canEdit: boolean;
  returnTo?: string;
}) {
  return (
    <Section title={t("donations.file.title")} collapsible={false} class="mt-6">
      {file ? (
        <ReceiptFileCard d={d} file={file} returnTo={returnTo} />
      ) : (
        <p class="opacity-70">
          {t("donations.file.empty")}{" "}
          {canEdit && (
            <a href={withReturnTo(`/donations/${d.id}/edit`, returnTo)} class="link link-primary">
              {t("donations.file.addLink")}
            </a>
          )}
        </p>
      )}
    </Section>
  );
}

// Edit page: upload/replace/remove. Own multipart form, saved immediately and independent of the donation form above.
function ReceiptFileForm({
  d,
  file,
  returnTo,
}: {
  d: DonationRow;
  file?: ReceiptFile;
  returnTo?: string;
}) {
  const pick =
    "var f=this.files[0],l=this.form.querySelector('[data-name]');l.textContent=f?f.name+' ('+Math.max(1,Math.round(f.size/1024))+' KB)':'';this.form.querySelector('button').disabled=!f";
  return (
    <div class="max-w-xl">
      <div class="divider" />
      <h2 class="font-semibold mb-3">{t("donations.file.title")}</h2>
      {file && (
        <div class="mb-3">
          <ReceiptFileCard d={d} file={file} editable returnTo={returnTo} />
        </div>
      )}
      <form
        method="post"
        action={withReturnTo(`/donations/${d.id}/receipt-file`, returnTo)}
        enctype="multipart/form-data"
        class="space-y-2"
      >
        <label class="relative flex flex-col items-center gap-1 rounded-box border-2 border-dashed border-base-300 p-6 text-center hover:border-primary focus-within:border-primary">
          <Icon name="icon-[tabler--cloud-upload]" class="h-8 w-8 opacity-60" />
          <span class="font-medium">{t("donations.file.drop")}</span>
          <span class="text-sm opacity-70">{t("donations.file.hint")}</span>
          <span data-name class="text-sm font-medium text-primary" />
          <input
            type="file"
            name="file"
            required
            accept="application/pdf,image/jpeg,image/png"
            class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            aria-label={t("donations.file.drop")}
            onchange={pick}
          />
        </label>
        <div class="flex flex-wrap items-center gap-3">
          <button type="submit" class="btn btn-primary btn-sm" disabled>
            {t(file ? "donations.file.replace" : "donations.file.upload")}
          </button>
          <span class="text-sm opacity-70">{t("donations.file.immediate")}</span>
        </div>
      </form>
    </div>
  );
}

// Receipt preview + XML button for the donation detail page (open/issued only).
function ReceiptSection({
  d,
  config,
  perms,
  returnTo,
}: {
  d: NonNullable<Awaited<ReturnType<typeof fetchDonation>>>;
  config: Record<string, string>;
  perms: Set<string>;
  returnTo?: string;
}) {
  const orgComplete = isOrgConfigCompleteForReceipts(config);
  const missingOrg = new Set(Object.values(missingReceiptFields(config)).flat());
  const p = d.donor.person;
  const addressMissing = !p.street || !p.houseNumber || !p.zip || !p.city;

  const row = (label: string, value: unknown, missing = false) => (
    <tr>
      <th class="font-semibold w-48">{label}</th>
      <td class={missing || !value ? "text-error" : ""}>
        {value || t("donations.receipt.missing")}
      </td>
    </tr>
  );

  const issued = d.receiptStatus === "issued";
  const mainLabel = t(issued ? "donations.receipt.download" : "donations.receipt.generate");

  return (
    <Section
      title={t("donations.receipt.title")}
      collapsible={false}
      actions={
        <div class="flex flex-wrap justify-end gap-2">
          <ReceiptStatusButtons d={d} returnTo={returnTo} />
          <form method="post" action={withReturnTo(`/donations/${d.id}/mark-issued`, returnTo)}>
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              disabled={!orgComplete}
              title={t(
                issued ? "donations.receipt.downloadHint" : "donations.receipt.generateHint",
              )}
              aria-label={mainLabel}
            >
              <ActionContent icon="icon-[tabler--download]" label={mainLabel} variant="primary" />
            </button>
          </form>
        </div>
      }
    >
      {!orgComplete && <OrgIncompleteAlert config={config} perms={perms} />}

      {d.receiptStatus === "issued" && d.receiptIssuedAt && (
        <div class="alert alert-info max-w-2xl mb-4">
          <span>
            {t("donations.warn.receiptIssued")}{" "}
            {t("donations.receipt.issuedBy", {
              name: d.issuer?.name ?? t("donations.receipt.issuedByUnknown"),
              date: formatDateObj(d.receiptIssuedAt),
            })}
          </span>
        </div>
      )}

      {addressMissing && (
        <div class="alert alert-error max-w-2xl mb-4">
          <span>
            {t("donations.receipt.addressMissing")}{" "}
            <a href={`/donors/${d.donorId}/edit`} class="link">
              {t("donations.receipt.addressMissingLink")}
            </a>
          </span>
        </div>
      )}

      <h2 class="font-semibold mb-2">{t("donations.receipt.previewTitle")}</h2>
      <table class="table max-w-2xl mb-4">
        <tbody>
          {row(t("donations.receipt.previewRecipient"), recipientName(p))}
          {row(t("donations.receipt.previewAddress"), addressMissing ? null : <Address p={p} />)}
          {row(t("donations.receipt.summaryAmount"), formatAmount(d.amount))}
          {row(t("donations.receipt.summaryDate"), formatDate(d.date))}
          {row(t("donations.receipt.previewType"), typeLabel(d.type))}
          {row(t("donations.receipt.previewPurpose"), d.purpose ?? "—")}
          {row(
            t("donations.receipt.previewTaxOffice"),
            config.taxOffice,
            missingOrg.has("taxOffice"),
          )}
          {row(
            t("donations.receipt.previewTaxNumber"),
            config.taxExemptionNumber,
            missingOrg.has("taxExemptionNumber"),
          )}
          {row(
            t("donations.receipt.previewTaxDate"),
            config.taxExemptionDate ? formatDate(config.taxExemptionDate) : "",
            missingOrg.has("taxExemptionDate"),
          )}
        </tbody>
      </table>

      <p class="text-sm opacity-80 mb-2 max-w-2xl">{t("donations.receipt.explanation")}</p>
      <a
        href="https://www.formulare-bfinv.de/ffw/action/invoke.do?id=034122"
        target="_blank"
        rel="noopener"
        class="link text-sm"
      >
        {t("donations.receipt.officialFormLink")}
      </a>
    </Section>
  );
}

// ── Routes ───────────────────────────────────────────────────────────────────

export type SortKey = "date" | "donor" | "amount";
const SORT_KEYS: readonly SortKey[] = ["date", "donor", "amount"];
const DONOR_SORT_KEYS: readonly DonorSortKey[] = ["donor", "count", "amount", "last"];
const RECEIPT_STATUSES = ["open", "issued", "not_required"] as const;
// Cash booking filter: "none" = no open/booked cash entry (home tile "Spenden ohne Kassenbuchung").
const BOOKING_FILTERS = ["none"] as const;

type Sortable = {
  date: string;
  amount: string | number;
  donor: { person: { firstName: string; lastName: string; companyName?: string | null } };
};

// Default order (date desc → name → first name) is the tiebreaker for every sort.
export function sortDonations<T extends Sortable>(
  list: T[],
  sort: SortKey = "date",
  dir: "asc" | "desc" = "desc",
): T[] {
  const name = (d: T) => d.donor.person.companyName || d.donor.person.lastName;
  const base = (a: T, b: T) =>
    b.date.localeCompare(a.date) ||
    name(a).localeCompare(name(b), "de") ||
    a.donor.person.firstName.localeCompare(b.donor.person.firstName, "de");
  const cmp = (a: T, b: T) =>
    sort === "amount"
      ? Number(a.amount) - Number(b.amount)
      : sort === "donor"
        ? name(a).localeCompare(name(b), "de") ||
          a.donor.person.firstName.localeCompare(b.donor.person.firstName, "de")
        : a.date.localeCompare(b.date);
  const sign = dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => sign * cmp(a, b) || base(a, b));
}

const eur = (cents: number) => formatAmount(cents / 100);

function DonationStats({
  s,
  openHref,
  openSelected,
}: {
  s: DonationSummary;
  openHref: string;
  openSelected?: boolean;
}) {
  const dash = (n: number, text: string) => (s.count === 0 ? "–" : n === 0 ? "0" : text);
  return (
    <StatsBar
      storageKey="donations_statsVisible"
      summary={
        <>
          <SummaryBadge tone="badge-warning">
            {s.open.count} {t("donations.stats.open")}
          </SummaryBadge>
          <SummaryBadge tone="badge-soft">
            {eur(s.cents)} {t("donations.stats.total")}
          </SummaryBadge>
          <SummaryBadge tone="badge-soft" tier={2}>
            {s.count} {t("donations.stats.count")}
          </SummaryBadge>
          <SummaryBadge tone="badge-soft" tier={3}>
            {s.count === 0 ? "–" : eur(s.averageCents)} {t("donations.stats.average")}
          </SummaryBadge>
          <SummaryBadge tone="badge-soft" tier={4}>
            {s.donors} {t("donations.stats.donors")}
          </SummaryBadge>
        </>
      }
    >
      <StatGrid id="donations-stats" cols={5}>
        <StatCard
          label={t("donations.stats.open")}
          value={s.open.count}
          tone="text-warning"
          link="filter"
          {...(openSelected ? { selected: true, href: openHref } : { href: openHref })}
        >
          <div class="stat-desc text-sm">{dash(s.open.count, eur(s.open.cents))}</div>
        </StatCard>
        <StatCard label={t("donations.stats.total")} value={eur(s.cents)} />
        <StatCard label={t("donations.stats.count")} value={s.count} />
        <StatCard
          label={t("donations.stats.average")}
          value={s.count === 0 ? "–" : eur(s.averageCents)}
        />
        <StatCard label={t("donations.stats.donors")} value={s.donors} />
      </StatGrid>
    </StatsBar>
  );
}

// GET /donations — list with donor-name search and date range (filtered in JS,
// same reasoning as members.tsx: the full set is small and already needs to be
// loaded for the filter to run over joined donor/person fields).
donationRoutes.get(
  "/",
  requireAuth(["donations:read", "donations:record", "donations:issue-receipts"]),
  async (c) => {
    const user = c.get("user");
    const q = c.req.query();
    const search = q.search ?? "";
    const range = parseRange(
      { ...q, start: q.from, end: q.to },
      todayStr(),
      "past",
      { start: "", end: "" },
      undefined,
      true,
    );
    const baseRange = parseRange({}, todayStr(), "past", { start: "", end: "" }, undefined, true);
    const { start: from, end: to } = range;
    const donorView = q.view === "donors";
    const sort: string = ((donorView ? DONOR_SORT_KEYS : SORT_KEYS) as readonly string[]).includes(
      q.sort ?? "",
    )
      ? q.sort!
      : donorView
        ? "donor"
        : "date";
    const dir =
      q.sort_dir === "asc" || q.sort_dir === "desc"
        ? q.sort_dir
        : sort === "donor"
          ? "asc"
          : "desc";
    const receipt = donorView ? [] : parseMulti(c.req.queries("receipt"), RECEIPT_STATUSES);
    // Booking status is cash data: only offered to users who may read the cash book.
    const canCashFilter = !donorView && hasCash(user.permissions, "read");
    const booking = canCashFilter ? parseMulti(c.req.queries("booking"), BOOKING_FILTERS) : [];

    const all = await fetchDonations();
    const booked =
      booking.length > 0 ? await donationEntries(all.map((d) => d.id)) : new Map<string, string>();
    const withFile = new Set(
      (await db.select({ id: donationReceiptFiles.donationId }).from(donationReceiptFiles)).map(
        (r) => r.id,
      ),
    );
    const needle = search.toLowerCase();
    const inRange = (d: { date: string }) => !(from && d.date < from) && !(to && d.date > to);
    const matchesName = (p: { firstName: string; lastName: string; companyName?: string | null }) =>
      !search ||
      `${p.companyName ?? ""} ${p.firstName} ${p.lastName}`.toLowerCase().includes(needle);
    const filtered = all.filter(
      (d) =>
        matchesName(d.donor.person) &&
        (receipt.length === 0 || receipt.includes(d.receiptStatus)) &&
        (booking.length === 0 || !booked.has(d.id)) &&
        inRange(d),
    );
    const { page: reqPage, pageSize } = parsePagination(q);
    const sorted = donorView ? [] : sortDonations(filtered, sort as SortKey, dir);
    // Donors without donations stay visible (0 / –); count, total and last donation refer to the selected range.
    const donorRows = donorView
      ? summarizeDonors(
          (
            (await db.query.donors.findMany({
              with: { person: { with: { member: true } } },
            })) as (DonorRow & { person: Person & { member: { id: string } | null } })[]
          ).filter((d) => matchesName(d.person)),
          all.filter(inRange),
          sort as DonorSortKey,
          dir,
        )
      : [];
    const total = donorView ? donorRows.length : sorted.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(reqPage, totalPages);
    const slice = <T,>(l: T[]) => l.slice((page - 1) * pageSize, page * pageSize);
    const pageRows = slice(sorted);
    const pageDonorRows = slice(donorRows);
    const state = {
      pageSize: q.pageSize ? pageSize : undefined,
      view: donorView ? "donors" : undefined,
      search,
      from,
      to,
      sort: q.sort ? sort : undefined,
      sort_dir: q.sort ? dir : undefined,
      receipt,
      booking,
    };
    const sortUrl = (col: string) =>
      buildListUrl("/donations", state, {
        sort: col,
        sort_dir:
          sort === col ? (dir === "asc" ? "desc" : "asc") : col === "donor" ? "asc" : "desc",
      });
    const th = (col: string, label: string, cls = "") => (
      <th class={cls} aria-sort={ariaSort(col, sort, dir)}>
        <a href={sortUrl(col)} class="link link-hover">
          {label} <SortIcon col={col} active={sort} dir={dir} />
        </a>
      </th>
    );
    const viewUrl = (view?: string) =>
      buildListUrl("/donations", { view, search, from, to, pageSize: state.pageSize });
    const views: TitleSwitchItem[] = [
      {
        active: !donorView,
        href: viewUrl(),
        label: t("donations.view.donations"),
        icon: "icon-[tabler--cash]",
      },
      {
        active: donorView,
        href: viewUrl("donors"),
        label: t("donations.tabs.donors"),
        icon: "icon-[tabler--heart-handshake]",
      },
    ];
    const presets = rangePresets(todayStr(), "past", undefined, true);
    // Seitensuche und Filterdialog sind getrennte GET-Formulare: jedes trägt den Zustand des anderen als Hidden-Felder mit.
    const keep: [string, string][] = [
      ...(donorView ? [["view", "donors"] as [string, string]] : []),
      ...(q.pageSize ? [["pageSize", String(pageSize)] as [string, string]] : []),
      ...(q.sort
        ? ([
            ["sort", sort],
            ["sort_dir", dir],
          ] as [string, string][])
        : []),
    ];
    const rangeHidden = Object.entries(rangeParams(range, { start: "from", end: "to" })).filter(
      (e): e is [string, string] => !!e[1],
    );
    const canLink =
      user.permissions.has("members:read") && (await readableMemberIds(user.memberScope?.read));
    const canRecord = user.permissions.has("donations:record");

    const openSelected = receipt.length === 1 && receipt[0] === "open";

    return c.html(
      <Layout
        title={
          donorView
            ? `${t("donations.tabs.donors")} · ${t("donations.title")}`
            : t("donations.title")
        }
        user={user}
      >
        <PageHeader
          title={<TitleSwitch items={views} />}
          actions={
            <>
              {canRecord &&
                (donorView ? (
                  <HeaderAction
                    variant="primary"
                    icon="icon-[tabler--plus]"
                    label={t("donors.addDonor")}
                    href="/donors/new"
                    attrs={overlayTrigger("/donors/new")}
                    class="btn-primary"
                  />
                ) : (
                  <HeaderAction
                    variant="primary"
                    icon="icon-[tabler--plus]"
                    label={t("donations.newDonation")}
                    href="/donations/new"
                    class="btn-primary"
                  />
                ))}
            </>
          }
        />

        {!donorView && (
          <DonationStats
            s={summarizeDonations(filtered)}
            openHref={buildListUrl("/donations", {
              ...state,
              receipt: openSelected ? undefined : ["open"],
            })}
            openSelected={openSelected}
          />
        )}

        <PageSearch
          label={t("donations.title")}
          value={search}
          hidden={[
            ...keep,
            ...rangeHidden,
            ...receipt.map((r): [string, string] => ["receipt", r]),
            ...booking.map((b): [string, string] => ["booking", b]),
          ]}
        />
        <FilterDialog
          navbar
          id="donations-filter-dialog"
          hidden={[...keep, ...(search ? [["search", search] as [string, string]] : [])]}
          labels={{
            ...navFilterLabels(),
            title: t("donations.filter.title"),
            quick: t("donations.filter.quick"),
          }}
          quick={
            donorView
              ? []
              : [
                  { label: t("donations.filter.quick.open"), values: { receipt: ["open"] } },
                  {
                    label: t("donations.filter.quick.openLastYear"),
                    values: { receipt: ["open"], range: ["lastYear"] },
                  },
                ]
          }
          sections={[
            {
              type: "custom",
              param: "range",
              title: t("filter.quick.label"),
              selected:
                range.mode === "default" || (range.mode === "preset" && range.id === "all")
                  ? []
                  : ["1"],
              node: (
                <QuickRangeFilter
                  presets={presets}
                  range={range}
                  base={baseRange}
                  dir="past"
                  action="/donations"
                  names={{ start: "from", end: "to" }}
                  bare
                  href={(p) =>
                    buildListUrl(
                      "/donations",
                      {
                        view: state.view,
                        pageSize: state.pageSize,
                        search,
                        sort: state.sort,
                        sort_dir: state.sort_dir,
                        receipt,
                      },
                      p,
                    )
                  }
                />
              ),
            },
            ...(donorView
              ? []
              : [
                  {
                    type: "chips" as const,
                    param: "receipt",
                    title: t("donations.filter.allReceipts"),
                    selected: receipt,
                    options: RECEIPT_STATUSES.map((v) => ({
                      value: v,
                      tone:
                        v === "open" ? "btn-warning" : v === "issued" ? "btn-success" : undefined,
                      label: t(
                        `donations.table.${v === "open" ? "receiptOpen" : v === "issued" ? "receiptIssued" : "receiptNotRequired"}`,
                      ),
                    })),
                  },
                ]),
            ...(canCashFilter
              ? [
                  {
                    type: "chips" as const,
                    param: "booking",
                    title: t("donations.filter.booking"),
                    selected: booking,
                    options: [{ value: "none", label: t("donations.filter.booking.none") }],
                  },
                ]
              : []),
          ]}
        />

        <ClickToEditHint />
        {(donorView ? pageDonorRows.length === 0 : pageRows.length === 0) ? (
          <p class="text-center opacity-50 py-8">
            {t(donorView ? "donors.table.empty" : "donations.table.empty")}
          </p>
        ) : (
          <div class="overflow-x-auto">
            {donorView ? (
              <table class="table table-zebra table-cards w-full">
                <thead>
                  <tr>
                    {th("donor", t("donations.table.donor"))}
                    <th class="hidden md:table-cell">{t("donors.table.address")}</th>
                    {th("count", t("donations.table.count"), "text-right")}
                    {th("amount", t("donations.table.amount"), "text-right")}
                    {th("last", t("donations.table.last"), "hidden sm:table-cell")}
                  </tr>
                </thead>
                <tbody>
                  {pageDonorRows.map((r) => (
                    <tr
                      key={r.donor.id}
                      class={`cursor-pointer hover${r.count === 0 ? " opacity-60" : ""}`}
                      onclick={rowClick(`/donors/${r.donor.id}`, true)}
                    >
                      <td class="max-md:font-semibold">
                        <MemberLink memberId={r.donor.person.member?.id} canLink={canLink}>
                          {recipientName(r.donor.person)}
                        </MemberLink>
                        <MemberMark memberId={r.donor.person.member?.id} canLink={canLink} />
                      </td>
                      <td
                        data-label={t("donors.table.address")}
                        data-empty={
                          !(
                            r.donor.person.street ||
                            r.donor.person.houseNumber ||
                            r.donor.person.zip ||
                            r.donor.person.city
                          ) || undefined
                        }
                        class="hidden md:table-cell"
                      >
                        <Address p={r.donor.person} />
                      </td>
                      <td data-label={t("donations.table.count")} class="text-right">
                        <RowLink href={`/donors/${r.donor.id}`} ret>
                          {r.count}
                        </RowLink>
                      </td>
                      <td
                        data-label={t("donations.table.amount")}
                        class="text-right whitespace-nowrap"
                      >
                        {r.count ? eur(r.cents) : "–"}
                      </td>
                      <td
                        data-label={t("donations.table.last")}
                        data-empty={!r.last || undefined}
                        class="hidden sm:table-cell"
                      >
                        {r.last ? formatDate(r.last) : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table class="table table-zebra table-cards w-full">
                <thead>
                  <tr>
                    {th("date", t("donations.table.date"))}
                    {th("donor", t("donations.table.donor"))}
                    {th("amount", t("donations.table.amount"), "text-right")}
                    <th>{t("donations.table.purpose")}</th>
                    <th>{t("donations.table.receipt")}</th>
                    <th class="w-6">
                      <span class="sr-only">{t("donations.file.attached")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((d) => (
                    <tr
                      key={d.id}
                      class="cursor-pointer hover max-md:grid-cols-[1fr_auto]"
                      onclick={rowClick(`/donations/${d.id}`, true)}
                    >
                      <td class="max-md:col-start-1 max-md:row-start-2 max-md:text-sm max-md:opacity-60">
                        <RowLink href={`/donations/${d.id}`} ret>
                          {formatDate(d.date)}
                        </RowLink>
                        {withFile.has(d.id) && (
                          <span class="md:hidden ml-2" title={t("donations.file.attached")}>
                            <Icon
                              name="icon-[tabler--paperclip]"
                              class="w-4 h-4 align-text-bottom"
                            />
                          </span>
                        )}
                      </td>
                      <td class="max-md:col-start-1 max-md:row-start-1 max-md:font-semibold">
                        <MemberLink memberId={d.donor.person.member?.id} canLink={canLink}>
                          {recipientName(d.donor.person)}
                        </MemberLink>
                        <MemberMark memberId={d.donor.person.member?.id} canLink={canLink} />
                      </td>
                      <td class="text-right whitespace-nowrap max-md:col-start-2 max-md:row-start-1">
                        {formatAmount(d.amount)}
                      </td>
                      <td
                        data-empty={!d.purpose || undefined}
                        class="max-md:col-span-2 max-md:row-start-3 max-md:text-sm"
                      >
                        {d.purpose ?? "—"}
                      </td>
                      <td class="max-md:col-start-2 max-md:row-start-2 max-md:justify-end">
                        {d.receiptStatus === "issued" ? (
                          <span class="badge badge-success badge-sm">
                            {t("donations.table.receiptIssued")}
                          </span>
                        ) : d.receiptStatus === "not_required" ? (
                          <span class="badge badge-ghost badge-sm">
                            {t("donations.table.receiptNotRequired")}
                          </span>
                        ) : (
                          <span class="badge badge-warning badge-sm">
                            {t("donations.table.receiptOpen")}
                          </span>
                        )}
                      </td>
                      <td class="max-md:hidden!">
                        {withFile.has(d.id) && (
                          <span title={t("donations.file.attached")}>
                            <Icon name="icon-[tabler--paperclip]" class="w-4 h-4 opacity-60" />
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {canRecord && donorView && <Overlay id="overlay" bodyId="overlay-body" />}
        <Pager
          countLabel={t(donorView ? "donors.table.count" : "donations.table.countLabel", {
            count: total,
          })}
          page={page}
          totalPages={totalPages}
          pageUrl={(p) => buildListUrl("/donations", state, { page: p })}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          pageSizeStorageKey="donations_pageSize"
        />
      </Layout>,
    );
  },
);

// GET /donations/new
donationRoutes.get("/new", requireAuth("donations:record"), async (c) => {
  const user = c.get("user");
  return c.html(
    <Layout title={t("donations.newDonation")} user={user}>
      <PageHeader
        title={t("donations.newDonation")}
        backHref="/donations"
        subtitle={t("common.requiredLegend")}
        actions={<FormActions formId="donation-form" />}
      />
      <form id="donation-form" method="post" action="/donations" class="space-y-4 max-w-xl">
        <DonorPickerFields />
        <div class="divider" />
        <DonationFormFields showTodayButton />
      </form>
    </Layout>,
  );
});

// POST /donations — creates the person (if new) / gets-or-creates the donor, then the donation
donationRoutes.post("/", requireAuth("donations:record"), async (c) => {
  const user = c.get("user");
  const body = await c.req.parseBody();
  const personId = trimmed(body, "personId") || undefined;
  const donorFields = parseDonorPersonFields(body);
  const donationFields = parseDonationFields(body);
  const dup = await duplicatePersonError(body, donorFields.values);
  const errors: Record<string, string> = {
    ...donorFields.errors,
    ...donationFields.errors,
    ...(dup ? { duplicate: dup } : {}),
  };

  if (Object.keys(errors).length > 0) {
    return c.html(
      <Layout title={t("donations.newDonation")} user={user}>
        <PageHeader
          title={t("donations.newDonation")}
          backHref="/donations"
          subtitle={t("common.requiredLegend")}
          actions={<FormActions formId="donation-form" />}
        />
        <form id="donation-form" method="post" action="/donations" class="space-y-4 max-w-xl">
          <DonorPickerFields personId={personId} values={donorFields.values} errors={errors} />
          <div class="divider" />
          <DonationFormFields values={donationFields.values} errors={errors} showTodayButton />
        </form>
      </Layout>,
      422,
    );
  }

  const newId = await db.transaction(async (tx) => {
    let pid = personId;
    if (pid) {
      await tx.update(persons).set(donorFields.values).where(eq(persons.id, pid));
    } else {
      const [person] = await tx.insert(persons).values(donorFields.values).returning();
      pid = person.id;
    }
    const donor = await getOrCreateDonor(tx, pid);
    const [row] = await tx
      .insert(donations)
      .values({
        donorId: donor.id,
        amount: donationFields.values.amount.replace(",", "."),
        date: donationFields.values.date,
        type: (donationFields.values.type || null) as DonationType | null,
        purpose: donationFields.values.purpose || null,
      })
      .returning({ id: donations.id });
    return row.id;
  });

  setFlash(c, t("donations.flash.created"), "success");
  return c.redirect(`/donations/${newId}`);
});

const canDelete = (user: { permissions: Set<string> }, d: { receiptStatus: string }) =>
  user.permissions.has("donations:delete") && d.receiptStatus !== "issued";

// GET /donations/:id — read-only; everyone who can see the list
donationRoutes.get(
  "/:id",
  requireAuth(["donations:read", "donations:record", "donations:issue-receipts"]),
  async (c) => {
    const user = c.get("user");
    const returnTo = returnToOf(c);
    const d = await fetchDonation(c.req.param("id"));
    if (!d) return c.notFound();
    const canLink =
      user.permissions.has("members:read") && (await readableMemberIds(user.memberScope?.read));
    const canRecord = user.permissions.has("donations:record");
    const canIssue = user.permissions.has("donations:issue-receipts");
    const showReceipt = canIssue && d.receiptStatus !== "not_required";
    const config = showReceipt ? await loadOrgConfig() : {};
    const file = canIssue
      ? (
          await db
            .select()
            .from(donationReceiptFiles)
            .where(eq(donationReceiptFiles.donationId, d.id))
        )[0]
      : undefined;
    const canCashRead = hasCash(user.permissions, "read");
    const canCashBook = hasCash(user.permissions, "manage");
    const cashEntryId =
      canCashRead || canCashBook ? (await donationEntries([d.id])).get(d.id) : undefined;
    const cashReady = canCashBook && !cashEntryId && (await listYears()).length > 0;
    const suggest = cashReady ? await suggestDonationDate(d.date) : undefined;

    return c.html(
      <Layout title={t("donations.title")} user={user}>
        <PageHeader
          title={
            <>
              <MemberLink memberId={d.donor.person.member?.id} canLink={canLink}>
                {recipientName(d.donor.person)}
              </MemberLink>
              <MemberMark memberId={d.donor.person.member?.id} canLink={canLink} class="w-6 h-6" />
            </>
          }
          backHref="/donations"
          returnTo={returnTo}
          actions={
            <>
              {suggest && (
                <HeaderAction
                  icon="icon-[tabler--wallet]"
                  label={t("cash.donation.book")}
                  class="btn-outline btn-primary"
                  onclick="document.getElementById('cash-book').showModal()"
                />
              )}
              <DetailActions
                editHref={
                  canRecord || canIssue
                    ? withReturnTo(`/donations/${d.id}/edit`, returnTo)
                    : undefined
                }
                remove={
                  canDelete(user, d) && (
                    <form
                      id="donation-delete-form"
                      method="post"
                      action={`/donations/${d.id}/delete`}
                      onsubmit={`return confirm(\'${t("donations.confirmDelete")}\')`}
                    >
                      <HeaderAction
                        icon="icon-[tabler--trash]"
                        label={t("common.delete")}
                        form="donation-delete-form"
                        class="btn-outline btn-error"
                      />
                    </form>
                  )
                }
              />
            </>
          }
        />
        {cashEntryId && canCashRead && (
          <p class="mb-4">
            <a href={`/cash?status=booked`} class="badge badge-ghost gap-1">
              <Icon name="icon-[tabler--wallet]" class="w-3 h-3" />
              {t("cash.donation.inCash")}
            </a>
          </p>
        )}
        {suggest && (
          <ConfirmDialog
            id="cash-book"
            action={`/cash/donation/${d.id}`}
            title={t("cash.donation.title")}
            body={suggest.moved ? t("cash.donation.moved") : undefined}
            confirmLabel={t("cash.donation.book")}
          >
            <Field label={t("cash.donation.paidDate")} required>
              <input
                type="date"
                name="paidDate"
                value={suggest.date}
                max={cashToday()}
                class="input w-full"
              />
            </Field>
          </ConfirmDialog>
        )}
        {d.receiptStatus === "issued" && !canIssue && (
          <div class="alert alert-info max-w-xl mb-4">{t("donations.warn.receiptIssued")}</div>
        )}
        {!showReceipt && <ReceiptStatusActions d={d} canIssue={canIssue} returnTo={returnTo} />}
        <ViewGrid>
          <ViewField label={t("donations.form.amount")} value={formatAmount(d.amount)} />
          <ViewField label={t("donations.form.date")} value={formatDate(d.date)} />
          <ViewField label={t("donations.form.type")} value={typeLabel(d.type)} />
          <ViewField label={t("donations.form.purpose")} value={d.purpose} />
        </ViewGrid>
        {showReceipt && c.req.query("download") === "1" && (
          <iframe
            src={`/donations/${d.id}/receipt.xml`}
            class="hidden"
            title={t("donations.receipt.title")}
          />
        )}
        {showReceipt && (
          <ReceiptSection d={d} config={config} perms={user.permissions} returnTo={returnTo} />
        )}
        {canIssue && <ReceiptFileSection d={d} file={file} canEdit returnTo={returnTo} />}
      </Layout>,
    );
  },
);

// GET/POST /donations/:id/edit — donation fields only, donor is fixed once recorded
donationRoutes.get(
  "/:id/edit",
  requireAuth(["donations:read", "donations:record", "donations:issue-receipts"]),
  async (c) => {
    const user = c.get("user");
    const returnTo = returnToOf(c);
    const d = await fetchDonation(c.req.param("id"));
    if (!d) return c.notFound();
    const canRecord = user.permissions.has("donations:record");
    const canIssue = user.permissions.has("donations:issue-receipts");
    if (!canRecord && !canIssue) return c.redirect(withReturnTo(`/donations/${d.id}`, returnTo));
    const file = canIssue
      ? (
          await db
            .select()
            .from(donationReceiptFiles)
            .where(eq(donationReceiptFiles.donationId, d.id))
        )[0]
      : undefined;
    const canLink =
      user.permissions.has("members:read") && (await readableMemberIds(user.memberScope?.read));

    return c.html(
      <Layout title={t("donations.title")} user={user}>
        <PageHeader
          title={
            <>
              <MemberLink memberId={d.donor.person.member?.id} canLink={canLink}>
                {recipientName(d.donor.person)}
              </MemberLink>
              <MemberMark memberId={d.donor.person.member?.id} canLink={canLink} class="w-6 h-6" />
            </>
          }
          backHref="/donations"
          returnTo={returnTo}
          subtitle={t("common.requiredLegend")}
          actions={
            canRecord ? (
              <FormActions
                formId="donation-edit-form"
                cancelHref={withReturnTo(`/donations/${d.id}`, returnTo)}
              />
            ) : (
              <HeaderAction
                icon="icon-[tabler--arrow-left]"
                label={t("common.cancel")}
                href={withReturnTo(`/donations/${d.id}`, returnTo)}
                class="btn-outline"
              />
            )
          }
        />
        {d.receiptStatus === "issued" && (
          <div class="alert alert-info max-w-xl mb-4">{t("donations.warn.receiptIssued")}</div>
        )}
        <ReceiptStatusActions d={d} canIssue={canIssue} returnTo={returnTo} />
        {canRecord && (
          <form
            id="donation-edit-form"
            method="post"
            action={withReturnTo(`/donations/${d.id}/edit`, returnTo)}
            class="space-y-4 max-w-xl"
          >
            <DonationFormFields
              values={{
                amount: Number(d.amount).toFixed(2).replace(".", ","),
                date: d.date,
                type: d.type ?? "",
                purpose: d.purpose ?? "",
              }}
            />
          </form>
        )}
        {canIssue && <ReceiptFileForm d={d} file={file} returnTo={returnTo} />}
      </Layout>,
    );
  },
);

donationRoutes.post("/:id/edit", requireAuth("donations:record"), async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const id = c.req.param("id");
  const d = await fetchDonation(id);
  if (!d) return c.notFound();
  const canLink =
    user.permissions.has("members:read") && (await readableMemberIds(user.memberScope?.read));

  const body = await c.req.parseBody();
  const { values, errors } = parseDonationFields(body);

  if (Object.keys(errors).length > 0) {
    return c.html(
      <Layout title={t("donations.title")} user={user}>
        <PageHeader
          title={
            <>
              <MemberLink memberId={d.donor.person.member?.id} canLink={canLink}>
                {recipientName(d.donor.person)}
              </MemberLink>
              <MemberMark memberId={d.donor.person.member?.id} canLink={canLink} class="w-6 h-6" />
            </>
          }
          backHref="/donations"
          returnTo={returnTo}
          subtitle={t("common.requiredLegend")}
          actions={
            <FormActions
              formId="donation-edit-form"
              cancelHref={withReturnTo(`/donations/${d.id}`, returnTo)}
            />
          }
        />
        <form
          id="donation-edit-form"
          method="post"
          action={withReturnTo(`/donations/${d.id}/edit`, returnTo)}
          class="space-y-4 max-w-xl"
        >
          <DonationFormFields values={values} errors={errors} />
        </form>
      </Layout>,
      422,
    );
  }

  await db
    .update(donations)
    .set({
      amount: values.amount.replace(",", "."),
      date: values.date,
      type: (values.type || null) as DonationType | null,
      purpose: values.purpose || null,
    })
    .where(eq(donations.id, id));

  setFlash(c, t("donations.flash.saved"), "success");
  return c.redirect(withReturnTo(`/donations/${id}`, returnTo));
});

// POST /donations/:id/delete
donationRoutes.post("/:id/delete", requireAuth("donations:delete"), async (c) => {
  const id = c.req.param("id");
  const d = await fetchDonation(id);
  if (!d) return c.notFound();
  // Issued receipts are tax documents: the donation must stay.
  if (d.receiptStatus === "issued") {
    setFlash(c, t("donations.flash.deleteBlocked"), "error");
    return c.redirect(withReturnTo(`/donations/${id}`, returnToOf(c)));
  }
  await removeReceiptFile(id); // cascade only covers the DB row
  await db.delete(donations).where(eq(donations.id, id));
  setFlash(c, t("donations.flash.deleted"), "success");
  return c.redirect("/donations");
});

// GET /donations/:id/receipt.xml — the FFW-schema XML file itself, downloadable
// standalone (e.g. to re-download after mark-issued already ran once)
donationRoutes.get("/:id/receipt.xml", requireAuth("donations:issue-receipts"), async (c) => {
  const d = await fetchDonation(c.req.param("id"));
  if (!d) return c.notFound();

  const config = await loadOrgConfig();
  if (!isOrgConfigCompleteForReceipts(config)) return c.notFound();

  const xml = buildReceiptXml(d, config);
  c.header("Content-Type", "application/xml; charset=utf-8");
  c.header("Content-Disposition", `attachment; filename="${receiptFilename(d)}"`);
  return c.body(xml);
});

// POST /donations/:id/mark-issued — allowed from open and not_required; a second issue
// of an already issued receipt is rejected (receiptIssuedAt/issuedBy stay untouched).
// The XML stays downloadable via /receipt.xml.
donationRoutes.post("/:id/mark-issued", requireAuth("donations:issue-receipts"), async (c) => {
  const id = c.req.param("id");
  const user = c.get("user");
  const d = await fetchDonation(id);
  if (!d) return c.notFound();
  // Same guard as receipt.xml: without complete org data no file can be produced, so don't mark as issued.
  const returnTo = returnToOf(c);
  if (!isOrgConfigCompleteForReceipts(await loadOrgConfig()))
    return c.redirect(withReturnTo(`/donations/${id}`, returnTo));
  if (nextReceiptStatus(d.receiptStatus, "issue")) {
    await db
      .update(donations)
      .set({ receiptStatus: "issued", receiptIssuedAt: new Date(), issuedBy: user.id })
      .where(eq(donations.id, id));
  }
  // Page reloads with the new status and starts the download itself (an attachment response would leave the old page standing).
  return c.redirect(withReturnTo(`/donations/${id}?download=1`, returnTo));
});

// POST /donations/:id/receipt-status — markNotRequired / reopen / revoke (invalid transitions rejected)
donationRoutes.post("/:id/receipt-status", requireAuth("donations:issue-receipts"), async (c) => {
  const id = c.req.param("id");
  const d = await fetchDonation(id);
  if (!d) return c.notFound();
  const returnTo = returnToOf(c);
  const body = await c.req.parseBody();
  const action = trimmed(body, "action") as ReceiptAction;
  const next = nextReceiptStatus(d.receiptStatus, action);
  if (!next) {
    setFlash(c, t("donations.flash.statusInvalid"), "error");
    return c.redirect(withReturnTo(`/donations/${id}`, returnTo));
  }
  await db
    .update(donations)
    .set(
      next === "open"
        ? { receiptStatus: next, receiptIssuedAt: null, issuedBy: null }
        : { receiptStatus: next },
    )
    .where(eq(donations.id, id));
  setFlash(c, t("donations.flash.statusChanged"), "success");
  return c.redirect(withReturnTo(`/donations/${id}`, returnTo));
});

// ── Receipt file (optional PDF/JPEG/PNG attachment, one per donation) ────────

const fileFail = (c: any, id: string, key: Parameters<typeof t>[0]) => {
  setFlash(c, t(key), "error");
  return c.redirect(withReturnTo(`/donations/${id}/edit`, returnToOf(c)));
};

donationRoutes.post(
  "/:id/receipt-file",
  requireAuth("donations:issue-receipts"),
  bodyLimit({
    maxSize: MAX_RECEIPT_BYTES + 512 * 1024,
    onError: (c) => fileFail(c, c.req.param("id")!, "donations.file.tooLarge"),
  }),
  async (c) => {
    const id = c.req.param("id");
    const user = c.get("user");
    if (!(await fetchDonation(id))) return c.notFound();
    const f = (await c.req.parseBody()).file;
    if (!(f instanceof File) || f.size === 0) return fileFail(c, id, "donations.file.missing");
    if (f.size > MAX_RECEIPT_BYTES) return fileFail(c, id, "donations.file.tooLarge");
    const bytes = new Uint8Array(await f.arrayBuffer());
    const contentType = detectReceiptType(bytes);
    if (!contentType) return fileFail(c, id, "donations.file.invalidType");
    await writeReceiptFile(id, bytes);
    const row = { contentType, size: bytes.length, uploadedAt: new Date(), uploadedBy: user.id };
    try {
      await db
        .insert(donationReceiptFiles)
        .values({ donationId: id, ...row })
        .onConflictDoUpdate({ target: donationReceiptFiles.donationId, set: row });
    } catch (e) {
      await removeReceiptFile(id).catch(() => {});
      logger.error(
        { err: e instanceof Error ? e.message : "unknown", donationId: id },
        "receipt file metadata failed",
      );
      return fileFail(c, id, "donations.file.failed");
    }
    setFlash(c, t("donations.file.saved"), "success");
    return c.redirect(withReturnTo(`/donations/${id}/edit`, returnToOf(c)));
  },
);

donationRoutes.get("/:id/receipt-file", requireAuth("donations:issue-receipts"), async (c) => {
  const id = c.req.param("id");
  const d = await fetchDonation(id);
  const [meta] = d
    ? await db.select().from(donationReceiptFiles).where(eq(donationReceiptFiles.donationId, id))
    : [];
  if (!d || !meta) return c.notFound();
  let body: Buffer;
  try {
    body = await readReceiptFile(id);
  } catch {
    return c.notFound();
  }
  c.header("Content-Type", meta.contentType);
  c.header(
    "Content-Disposition",
    `inline; filename="${receiptFilename(d, RECEIPT_EXT[meta.contentType].slice(1))}"`,
  );
  c.header("X-Content-Type-Options", "nosniff");
  return c.body(body as unknown as ArrayBuffer);
});

donationRoutes.post(
  "/:id/receipt-file/delete",
  requireAuth("donations:issue-receipts"),
  async (c) => {
    const id = c.req.param("id");
    if (!(await fetchDonation(id))) return c.notFound();
    await db.delete(donationReceiptFiles).where(eq(donationReceiptFiles.donationId, id));
    await removeReceiptFile(id);
    setFlash(c, t("donations.file.removed"), "success");
    return c.redirect(withReturnTo(`/donations/${id}/edit`, returnToOf(c)));
  },
);
