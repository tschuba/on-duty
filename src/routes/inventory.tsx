import { Hono } from "hono";
import { RowLink, rowClick } from "../components/row-link.js";
import { FilterDialog, navFilterLabels } from "../components/filter-dialog.js";
import { PageSearch } from "../components/page-search.js";
import {
  Field,
  PublicDescription,
  RichTextField,
  ViewField,
  ViewGrid,
} from "../components/field.js";
import { and, asc, eq, gte, ilike, inArray, lte, isNull, or } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  inventoryItems,
  inventoryTemplates,
  inventoryItemTags,
  inventoryItemNumbers,
  inventoryItemSerials,
  inventoryInspections,
  inventoryInspectionRecords,
  inventoryInspectionTemplates,
  inventoryItemAssignments,
  lendingItems,
  lendingLoans,
  members,
  persons,
} from "../db/schema/index.js";
import { HelpLink } from "../components/help-link.js";
import { Icon } from "../components/icon.js";
import { Menu } from "../components/menu.js";
import { LocationPicker } from "../components/location-picker.js";
import { EntityPicker, PickerOptions } from "../components/entity-picker.js";
import { ImpressumHint } from "../components/impressum-hint.js";
import { TAG_STYLES, TagAvatar, TagBadges } from "../components/tag-badges.js";
import { DetailActions, FormActions, HeaderAction, PageHeader } from "../components/page-header.js";
import { DeleteDialog } from "../components/delete-dialog.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { Layout } from "../components/layout.js";
import { t, tDynamic } from "../i18n/index.js";
import { sanitizeRichText } from "../lib/sanitize.js";
import { setFlash } from "../lib/flash.js";
import {
  createItem,
  deleteInspectionRecord,
  latestInspectionDate,
  recordInspection,
  updateItem,
} from "../lib/inventory-store.js";
import { formatDate } from "../lib/format.js";
import { ChipInput } from "../components/chip-input.js";
import { trimmed, parseTags, parseList } from "../lib/forms.js";
import { fillReturnTo, returnToOf, safeReturnTo, withReturnTo } from "../lib/return-to.js";
import {
  tagVocabulary,
  canonicalizeTags,
  TAG_SUGGESTIONS_ID,
  tagSuggestionsJson,
} from "../lib/tags.js";
import { buildListUrl, parseMulti, parsePagination, PAGE_SIZE_OPTIONS } from "../lib/list-query.js";
import { QuickRangeFilter } from "../components/quick-range-filter.js";
import { addMonths, parseRange, rangeParams, rangePresets } from "../lib/quick-range.js";
import { Pager } from "../components/pager.js";
import {
  matchesTagFilter,
  splitByCoordinates,
  earliestDueStatus,
  dueText,
  type DueStatus,
  dueSoonEnd,
  generateInspectionDueItems,
  isIsoDate,
  isUniqueViolation,
  isInspectionNameViolation,
  nextDueDate,
  parseInspectionRows,
  diffInspections,
  INSPECTION_NAME_MAX,
  type InspectionFormRow,
  type InspectionRowError,
  INVENTORY_FIELDS,
  type InventoryField,
  hasField,
  isFieldEmpty,
  parseCoordinates,
  normalizeFieldValue,
  type FieldDefType,
} from "../lib/inventory.js";
import { inventoryFieldDefs, inventoryFieldValues } from "../db/schema/index.js";
import { availableQuantity, itemStatus, loanStatus } from "../lib/lending.js";
import { memberStatus } from "../lib/member-status.js";
import { loadMembersWithRelations } from "../lib/members-query.js";
import { env } from "../env.js";
import { ToggleFilter } from "../components/toggle-filter.js";
import { QrCode } from "../components/qr-code.js";
import { loadOrgConfig } from "../lib/org-config.js";
import { inventoryFieldRoutes, inventoryTitle, renderFieldList } from "./inventory-fields.js";
import {
  inventoryInspectionTemplateRoutes,
  inspectionTitle,
  renderTemplateList,
} from "./inventory-inspection-templates.js";
import {
  inventoryTemplateRoutes,
  renderTemplateList as renderItemTemplateList,
} from "./inventory-templates.js";
import { PUBLIC_DESCRIPTION_MAX_LENGTH } from "../lib/constants.js";
import { canReadLending } from "../lib/lending-perms.js";

export const inventoryRoutes = new Hono<{ Variables: Variables }>();
// Vor den /:id-Routen registrieren, sonst frisst /:id den Pfad.
inventoryRoutes.route("/fields", inventoryFieldRoutes);
inventoryRoutes.route("/inspection-templates", inventoryInspectionTemplateRoutes);
inventoryRoutes.route("/templates", inventoryTemplateRoutes);

// ── Types ────────────────────────────────────────────────────────────────────

type InventoryItemRow = typeof inventoryItems.$inferSelect;
type Tag = typeof inventoryItemTags.$inferSelect;
type ItemNumber = typeof inventoryItemNumbers.$inferSelect;
type ItemSerial = typeof inventoryItemSerials.$inferSelect;
type MemberRow = typeof members.$inferSelect;
type Person = { firstName: string; lastName: string };
type AssignmentWithMember = typeof inventoryItemAssignments.$inferSelect & {
  member: MemberRow & { person: Person };
};
type FreeDef = typeof inventoryFieldDefs.$inferSelect;
type Inspection = typeof inventoryInspections.$inferSelect;
type ItemWithRelations = InventoryItemRow & {
  tags: Tag[];
  numbers: ItemNumber[];
  serials: ItemSerial[];
  assignments: AssignmentWithMember[];
  inspections: Inspection[];
  fieldValues?: (typeof inventoryFieldValues.$inferSelect & { fieldDef: FreeDef })[];
};

// Only members who can actually carry PSA get offered in the assignment picker.
const ASSIGNABLE_MEMBER_STATUSES = new Set(["active", "youth"]);

// ── Form field parsing ───────────────────────────────────────────────────────

type AssignmentInput = { memberId: string; name: string; quantity: number };

export type InventoryFieldValues = {
  name: string;
  commissionedAt: string;
  numbersList?: string[];
  purchasePrice: string;
  notes: string;
  tagsList?: string[];
  serialsList?: string[];
  // Prüfarten (Feld "inspection"): Zeilen roh fürs Rendern, Fehler je Zeilenindex, Vorschläge fürs <datalist>.
  inspectionRows?: InspectionFormRow[];
  inspectionErrors?: Record<number, InspectionRowError>;
  inspectionSuggestions?: { name: string; intervalMonths: number | null }[];
  quantity: string;
  // Single-item mode (quantity 1): one optional assignment, same UI as before.
  assignedMemberId: string;
  // Batch mode (quantity > 1): JSON-encoded AssignmentInput[], synced from the
  // chip list by client-side JS (same pattern as the tags hidden field).
  assignments: string;
  // "Feld hinzufügen": welche festen Felder dieser Posten hat (s. INVENTORY_FIELDS).
  enabledFieldsList?: InventoryField[];
  // Freie Felder: freeRaw[defId] vorhanden = am Posten aktiv (Wert roh, darf leer sein); freeDefs nur fürs Rendern.
  freeRaw?: Record<string, string>;
  freeDefs?: FreeDef[];
  // Sperrgrund je festem Feld bzw. freier Felddefinition (nur Bearbeiten): gefüllte Felder lassen sich nicht abwählen.
  fieldLocks?: Record<string, string>;
  locationText: string;
  coordinates: string; // ein Feld "lat, lng"; latitude/longitude werden daraus abgeleitet
  latitude: string;
  longitude: string;
};

export function parseInventoryFields(body: Record<string, any>): {
  values: InventoryFieldValues;
  errors: Record<string, string>;
} {
  const enabledFieldsList = parseList(body, "enabledFields").filter((f): f is InventoryField =>
    (INVENTORY_FIELDS as readonly string[]).includes(f),
  );
  const values: InventoryFieldValues = {
    name: trimmed(body, "name"),
    commissionedAt: trimmed(body, "commissionedAt"),
    purchasePrice: trimmed(body, "purchasePrice"),
    notes: trimmed(body, "notes"),
    quantity: trimmed(body, "quantity") || "1",
    assignedMemberId: trimmed(body, "assignedMemberId"),
    assignments: trimmed(body, "assignments") || "[]",
    enabledFieldsList,
    freeRaw: Object.fromEntries(
      parseList(body, "freeFields").map((id) => [id, trimmed(body, `ff_${id}`)]),
    ),
    locationText: trimmed(body, "locationText"),
    coordinates: trimmed(body, "coordinates"),
    latitude: "",
    longitude: "",
  };
  const coords = parseCoordinates(values.coordinates);
  values.latitude = coords.latitude;
  values.longitude = coords.longitude;

  const errors: Record<string, string> = {};
  if (!values.name) errors.name = t("common.required");
  if (values.purchasePrice && !Number.isFinite(Number(values.purchasePrice.replace(",", ".")))) {
    errors.purchasePrice = t("inventory.form.invalidNumber");
  }
  const quantityNum = Number(values.quantity);
  if (
    hasField(enabledFieldsList, "quantity") &&
    (!Number.isInteger(quantityNum) || quantityNum < 1)
  ) {
    errors.quantity = t("inventory.form.invalidQuantity");
  }
  if (hasField(enabledFieldsList, "location")) {
    if (coords.error) errors.coordinates = t("inventory.form.invalidCoordinate");
  }
  return { values, errors };
}

// Batch mode (quantity > 1, only with the "quantity" field): an assignment is
// "member holds N of the quantity", built from the client-side chip list.
function parseBatchAssignments(json: string): AssignmentInput[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (r): r is Record<string, unknown> =>
        Boolean(r) &&
        typeof (r as { memberId?: unknown }).memberId === "string" &&
        Boolean((r as { memberId: string }).memberId),
    )
    .map((r) => ({
      memberId: r.memberId as string,
      name: typeof r.name === "string" ? r.name : "",
      quantity: Math.max(1, Math.round(Number(r.quantity)) || 1),
    }));
}

// Resolves the submitted assignment(s) against quantity/retiredQuantity. Single-
// Single-item mode (quantity 1) keeps the one-member picker; batch mode (quantity > 1,
// only possible with "quantity" enabled) allows several members each holding a stated
// quantity, capped by what's left after retiring. Neither mode needs a specific category
// — gated purely by the "assignments" field (see 115_Inventar-Felder-Baukasten).
function resolveAssignments(
  values: InventoryFieldValues,
  enabledFields: readonly string[],
  quantity: number,
  retiredQuantity = 0,
): { assignments: { memberId: string; quantity: number }[]; error?: string } {
  if (!hasField(enabledFields, "assignments")) return { assignments: [] };
  if (hasField(enabledFields, "quantity") && quantity > 1) {
    const assignments = parseBatchAssignments(values.assignments).map(({ memberId, quantity }) => ({
      memberId,
      quantity,
    }));
    const assignedTotal = assignments.reduce((sum, a) => sum + a.quantity, 0);
    if (assignedTotal + retiredQuantity > quantity)
      return { assignments, error: t("inventory.form.assignedExceedsQuantity") };
    return { assignments };
  }
  if (values.assignedMemberId)
    return { assignments: [{ memberId: values.assignedMemberId, quantity: 1 }] };
  return { assignments: [] };
}

// Which fixed fields are visible/stored is purely enabledFields (see 115_Inventar-Felder-Baukasten).
export function toInsertValues(values: InventoryFieldValues) {
  const enabledFields = values.enabledFieldsList ?? [];
  const hasQuantity = hasField(enabledFields, "quantity");
  const quantity = hasQuantity ? Math.max(1, Math.round(Number(values.quantity)) || 1) : 1;
  const hasLocation = hasField(enabledFields, "location");
  return {
    name: values.name,
    commissionedAt: values.commissionedAt || null,
    purchasePrice: values.purchasePrice ? values.purchasePrice.replace(",", ".") : null,
    notes: values.notes || null,
    quantity,
    enabledFields: [...enabledFields],
    locationText: hasLocation ? values.locationText || null : null,
    latitude: hasLocation ? values.latitude || null : null,
    longitude: hasLocation ? values.longitude || null : null,
  };
}

// ── Inventory numbers ────────────────────────────────────────────────────────

const NUMBER_MAX_LENGTH = 100;

const natural = (a: string, b: string) => a.localeCompare(b, "de", { numeric: true });

export function sortedNumbers(item: { numbers?: { number: string }[] }): string[] {
  return (item.numbers ?? []).map((n) => n.number).sort(natural);
}

export function sortedSerials(item: { serials?: { serial: string }[] }): string[] {
  return (item.serials ?? []).map((n) => n.serial).sort(natural);
}

// Seriennummern: höchstens eine pro Stück, nicht global eindeutig. Nur mit dem Feld "serials".
function validateSerials(serials: string[], quantity: number): string | undefined {
  if (serials.length > quantity) return t("inventory.form.serialsTooMany", { max: quantity });
  // eslint-disable-next-line no-control-regex
  if (serials.some((n) => n.length > NUMBER_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(n)))
    return t("inventory.form.numberInvalid");
  return undefined;
}

// Returns an error message or undefined. Numbers are globally unique and case-sensitive;
// numbers of archived items stay taken. A race past this check hits the unique index.
async function validateNumbers(
  numbers: string[],
  quantity: number,
  selfId?: string,
): Promise<string | undefined> {
  if (numbers.length > quantity) return t("inventory.form.numbersTooMany", { max: quantity });
  // eslint-disable-next-line no-control-regex
  if (numbers.some((n) => n.length > NUMBER_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(n)))
    return t("inventory.form.numberInvalid");
  if (numbers.length === 0) return undefined;
  const rows = await db.query.inventoryItemNumbers.findMany({
    where: inArray(inventoryItemNumbers.number, numbers),
    with: { item: true },
  });
  const taken = rows.find((r) => r.inventoryItemId !== selfId);
  if (!taken) return undefined;
  const item = taken.item;
  return t("inventory.form.numberTaken", {
    number: taken.number,
    item: item.name,
    archived: item.retiredAt ? ` ${t("inventory.form.archivedSuffix")}` : "",
  });
}

// Menge 1: einfaches Textfeld; ab Menge 2: ChipInput. Beide tragen denselben Feldnamen,
// das jeweils verborgene Feld ist disabled (wird nicht gesendet) — Umschalten per Skript.
function NumberListField({
  name,
  label,
  labelSingle,
  placeholder,
  placeholderSingle,
  values,
  quantity,
  error,
}: {
  name: string;
  label: string;
  labelSingle: string;
  placeholder: string;
  placeholderSingle: string;
  values?: string[];
  quantity: number;
  error?: string;
}) {
  const multi = quantity > 1;
  const list = values ?? [];
  return (
    <div data-numlist>
      <div data-numlist-single class={multi ? "hidden" : ""}>
        <Field label={labelSingle}>
          <input
            type="text"
            name={name}
            value={list[0] ?? ""}
            placeholder={placeholderSingle}
            disabled={multi}
            maxlength={NUMBER_MAX_LENGTH}
            class={`input w-full${error ? " input-error" : ""}`}
          />
        </Field>
      </div>
      <div data-numlist-multi class={multi ? "" : "hidden"}>
        <ChipInput
          name={name}
          label={label}
          placeholder={placeholder}
          values={multi ? list : []}
          maxFrom="#inventory-quantity"
          max={quantity}
          hint={t("inventory.form.numbersCounter")}
        />
      </div>
      {error && <span class="text-error text-sm">{error}</span>}
      <script
        dangerouslySetInnerHTML={{
          __html: `
        if (!window.__numListBound) {
          window.__numListBound = true;
          function syncNumLists() {
            var qf = document.getElementById('inventory-quantity');
            var multi = (parseInt(qf && qf.value, 10) || 1) > 1;
            document.querySelectorAll('[data-numlist]').forEach(function(root) {
              var was = root.dataset.mode;
              var mode = multi ? 'multi' : 'single';
              if (was === mode) return;
              root.dataset.mode = mode;
              var single = root.querySelector('[data-numlist-single] input');
              var chipRoot = root.querySelector('[data-chip-input]');
              root.querySelector('[data-numlist-single]').classList.toggle('hidden', multi);
              root.querySelector('[data-numlist-multi]').classList.toggle('hidden', !multi);
              single.disabled = multi;
              chipRoot.querySelectorAll('[data-chip] input[type=hidden]').forEach(function(h){ h.disabled = !multi; });
              if (was && !multi && !single.value) { var first = chipRoot.querySelector('[data-chip]'); if (first) single.value = first.dataset.chip; }
              if (was && multi && single.value.trim()) chipAdd(chipRoot, single.value);
              chipRefresh(chipRoot);
            });
          }
          document.addEventListener('input', syncNumLists);
          document.addEventListener('DOMContentLoaded', syncNumLists);
        }
        if (typeof syncNumLists === 'function') syncNumLists();
      `,
        }}
      />
    </div>
  );
}

// ── Tag input (thin wrapper over the generic ChipInput) ─────────────────────

export async function TagSuggestions() {
  return (
    <script
      type="application/json"
      id={TAG_SUGGESTIONS_ID}
      dangerouslySetInnerHTML={{ __html: tagSuggestionsJson(await tagVocabulary()) }}
    />
  );
}

export function TagInput({ tags }: { tags?: string[] }) {
  return (
    <>
      <TagSuggestions />
      <ChipInput
        name="tags"
        label={t("inventory.form.tags")}
        placeholder={t("inventory.form.tagsPlaceholder")}
        values={tags}
        splitOnComma
        caseSensitive={false}
        suggestionsFrom={`#${TAG_SUGGESTIONS_ID}`}
      />
    </>
  );
}

// ── Assigned-member picker(s) (search existing aktiv/jugend members, no create) ─
// Single-item mode (quantity 1, ppe only): one member, same simple UI as before.
// Batch mode (quantity > 1): a list, each member with how many of the batch they hold.

function MemberPickerFields({ memberId, memberName }: { memberId?: string; memberName?: string }) {
  return (
    <div class="flex flex-col" data-field="assignments" data-show-batch="false">
      <p class="fieldset-legend">{t("inventory.form.assignedMember")}</p>
      <EntityPicker
        id="assignedMemberId"
        name="assignedMemberId"
        searchUrl="/inventory/search-members"
        selectedId={memberId}
        selectedName={memberName}
        placeholder={t("inventory.form.assignedMemberSearchPlaceholder")}
      />
    </div>
  );
}

function BatchAssignmentFields({ assignments }: { assignments: AssignmentInput[] }) {
  const serialized = JSON.stringify(
    assignments.map(({ memberId, quantity }) => ({ memberId, quantity })),
  );
  return (
    <div class="flex flex-col" data-field="assignments" data-show-batch="true">
      <p class="fieldset-legend">{t("inventory.form.assignedMembers")}</p>
      <div id="batch-assign-list" class="space-y-1 mb-2 empty:mb-0">
        {assignments.map((a) => (
          <div
            class="flex items-center gap-2 border border-base-300 rounded-box px-2 py-1"
            data-assignment
            data-member-id={a.memberId}
            data-member-name={a.name}
          >
            <span class="flex-1 text-sm">{a.name}</span>
            <input type="number" min="1" value={a.quantity} class="input-sm w-20 assignment-qty" />
            <button
              type="button"
              class="btn btn-ghost btn-sm assignment-remove"
              aria-label={t("common.remove")}
            >
              ×
            </button>
          </div>
        ))}
      </div>
      <div id="batch-assign-search">
        <EntityPicker
          searchUrl="/inventory/search-members"
          placeholder={t("inventory.form.assignedMemberSearchPlaceholder")}
        />
      </div>
      <input type="hidden" id="inventory-assignments" name="assignments" value={serialized} />
      <script
        dangerouslySetInnerHTML={{
          __html: `
        if (!window.__batchAssignBound) {
          window.__batchAssignBound = true;
          function syncBatchAssignments() {
            var rows = document.querySelectorAll('#batch-assign-list [data-assignment]');
            var list = Array.from(rows).map(function(row) {
              return { memberId: row.dataset.memberId, quantity: Math.max(1, parseInt(row.querySelector('.assignment-qty').value, 10) || 1) };
            });
            document.getElementById('inventory-assignments').value = JSON.stringify(list);
          }
          document.getElementById('batch-assign-search').addEventListener('picker:select', function(e) {
            var d = e.detail;
            var list = document.getElementById('batch-assign-list');
            var picker = document.getElementById('batch-assign-search').querySelector('[data-picker]');
            if (!list.querySelector('[data-member-id="' + d.id + '"]')) {
              var row = document.createElement('div');
              row.className = 'flex items-center gap-2 border border-base-300 rounded-box px-2 py-1';
              row.setAttribute('data-assignment', '');
              row.dataset.memberId = d.id;
              row.dataset.memberName = d.name;
              row.innerHTML = '<span class="flex-1 text-sm"></span>' +
                '<input type="number" min="1" value="1" class="input-sm w-20 assignment-qty" />' +
                '<button type="button" class="btn btn-ghost btn-sm assignment-remove" aria-label="${t("common.remove")}">×</button>';
              row.querySelector('span').textContent = d.name;
              list.appendChild(row);
              syncBatchAssignments();
            }
            picker.querySelector('.picker-clear').click();
          });
          document.body.addEventListener('click', function(e) {
            if (e.target.closest('.assignment-remove')) {
              e.target.closest('[data-assignment]').remove();
              syncBatchAssignments();
            }
          });
          document.body.addEventListener('input', function(e) {
            if (e.target.classList.contains('assignment-qty')) syncBatchAssignments();
          });
        }
      `,
        }}
      />
    </div>
  );
}

// ── Field-dependent form sections ───────────────────────────────────────────

// No precedent in the code for dynamic show/hide of form fields — plain client-side
// classList toggle (same idea as the pagination <select> inline script in
// members.tsx), not an HTMX round-trip for a purely visual switch. Two toggles
// compose here: which fixed fields are checked, and whether quantity > 1 (batch) —
// data-field/data-show-batch express both without duplicating any input's `name`
// (duplicate names would silently clobber each other in FormData on submit).
const FORM_TOGGLE_SCRIPT = `
  function updateInventoryFormVisibility() {
    var on = {};
    document.querySelectorAll('input[name=enabledFields]:checked, input[type=hidden][name=enabledFields]').forEach(function(c) { on[c.value] = true; });
    var qtyInput = document.getElementById('inventory-quantity');
    // quantity is only meaningful with the "quantity" field; without it a stale value must not leak into batch mode
    if (qtyInput && !on.quantity && qtyInput.value !== '1') {
      qtyInput.value = '1';
      // programmatic changes fire no event; ChipInput listens for it to refresh label/counter/limit
      qtyInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var isBatch = Boolean(on.quantity && qtyInput && Number(qtyInput.value) > 1);
    document.querySelectorAll('[data-field]').forEach(function(el) {
      var fieldOk = Boolean(on[el.dataset.field]);
      var batchOk = el.dataset.showBatch === undefined || (el.dataset.showBatch === 'true') === isBatch;
      el.classList.toggle('hidden', !(fieldOk && batchOk));
    });
  }
  updateInventoryFormVisibility();
  // Zähl-Badge im Kartenkopf: erfasste Nummern (bei Menge > 1 "x/Menge"); Chips ändern das DOM, Tippen feuert input.
  function updateCountBadges() {
    var q = parseInt((document.getElementById('inventory-quantity') || {}).value, 10) || 1;
    document.querySelectorAll('[data-count-badge]').forEach(function(b) {
      var n = 0;
      document.querySelectorAll('[data-section="' + b.dataset.countBadge + '"] input[name="' + b.dataset.countBadge + '"]:not(:disabled)').forEach(function(i) { if (i.value.trim()) n++; });
      var txt = q > 1 ? n + '/' + q : String(n);
      if (b.textContent !== txt) b.textContent = txt; // sonst löst der Observer sich selbst aus
      b.classList.toggle('badge-success', q > 1 && n >= q);
      b.classList.toggle('hidden', n === 0 && q <= 1);
    });
  }
  updateCountBadges();
  document.addEventListener('input', updateCountBadges);
  new MutationObserver(updateCountBadges).observe(document.body, { childList: true, subtree: true });
  // Neu aktivierte Bereiche bis zum Speichern dezent markieren (kein Auto-Scroll); freie Felder werden hier ein-/ausgeblendet.
  function fieldToggled(cb) {
    updateInventoryFormVisibility();
    document.querySelectorAll('[data-section="' + cb.dataset.key + '"]').forEach(function(el) {
      if (cb.dataset.free) el.classList.toggle('hidden', !cb.checked);
      el.classList.toggle('field-new', cb.checked && !cb.defaultChecked);
    });
  }
`;

const INSPECTION_ROWS_SCRIPT = `
  function addInspectionRow() {
    document.getElementById('inspection-rows').appendChild(document.getElementById('inspection-row-template').content.cloneNode(true));
  }
  // "Aus Vorlage": Name aus dem <datalist> gewählt/getippt -> Standardintervall vorbelegen (nur wenn noch leer).
  document.addEventListener('change', function(e) {
    if (e.target.name !== 'insp_name') return;
    var interval = e.target.closest('[data-inspection-row]').querySelector('[name=insp_interval]');
    if (interval.value) return;
    var wanted = e.target.value.trim().toLowerCase();
    var opt = Array.prototype.find.call(document.querySelectorAll('#inspection-names option'), function(o) { return o.value.toLowerCase() === wanted; });
    if (opt && opt.dataset.interval) interval.value = opt.dataset.interval;
  });
`;

function InspectionRowFields({
  row,
  error,
}: {
  row: InspectionFormRow;
  error?: InspectionRowError;
}) {
  return (
    <div data-inspection-row class="space-y-1">
      <input type="hidden" name="insp_id" value={row.id} />
      <div class="grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] gap-2 items-start">
        <Field label={t("inventory.form.inspectionName")} class="col-span-2 sm:col-span-1">
          <input
            type="text"
            name="insp_name"
            list="inspection-names"
            maxlength={INSPECTION_NAME_MAX}
            value={row.name}
            class={`input w-full${error === "name" || error === "nameLength" || error === "duplicate" ? " input-error" : ""}`}
            placeholder={t("inventory.form.inspectionName")}
          />
        </Field>
        <Field label={t("inventory.form.inspectionInterval")}>
          <input
            type="number"
            name="insp_interval"
            min="1"
            max="120"
            value={row.interval}
            class={`input w-full${error === "interval" ? " input-error" : ""}`}
            placeholder={t("inventory.form.inspectionInterval")}
          />
        </Field>
        <Field label={t("inventory.form.inspectionLast")}>
          <input
            type="date"
            name="insp_last"
            value={row.last}
            class={`input w-full${error === "future" ? " input-error" : ""}`}
          />
        </Field>
        <Field label={t("inventory.form.inspectionDue")}>
          <input
            type="date"
            name="insp_due"
            value={row.due}
            class={`input w-full${error === "date" ? " input-error" : ""}`}
          />
        </Field>
        <button
          type="button"
          class="btn btn-ghost btn-square"
          aria-label={t("common.delete")}
          title={t("common.delete")}
          onclick="this.closest('[data-inspection-row]').remove()"
        >
          <Icon name="icon-[tabler--trash]" class="h-5 w-5" />
        </button>
      </div>
      {error && (
        <span class="text-error text-sm">{t(`inventory.form.inspectionError.${error}`)}</span>
      )}
    </div>
  );
}

const SECTION_ICONS: Record<string, `icon-[tabler--${string}]`> = {
  inspection: "icon-[tabler--clipboard-check]",
  numbers: "icon-[tabler--barcode]",
  serials: "icon-[tabler--hash]",
  location: "icon-[tabler--map-pin]",
  assignments: "icon-[tabler--user-check]",
};

// open gesetzt = einklappbar (<details>); offen, wenn befüllt oder fehlerhaft. Ohne open: feste Karte (z. B. Karte mit Leaflet-Map).
function SectionCard({
  field,
  children,
  open,
}: {
  field: InventoryField;
  children: unknown;
  open?: boolean;
}) {
  const icon = SECTION_ICONS[field];
  const title = (
    <>
      {icon && <Icon name={icon} class="h-5 w-5 opacity-60" />}
      {t(`inventory.field.${field}`)}
      {(field === "numbers" || field === "serials") && (
        <span data-count-badge={field} class="badge badge-sm badge-neutral hidden" />
      )}
    </>
  );
  return (
    <details
      data-field={field}
      data-section={field}
      class="card card-border bg-base-100 border-base-300 group"
      open={open ?? true}
    >
      <summary
        class={`card-body p-4 group-open:pb-0 list-none ${open === undefined ? "pointer-events-none" : "cursor-pointer"}`}
      >
        <h2 class="font-semibold flex items-center gap-2 min-h-8">
          {title}
          {open !== undefined && (
            <Icon
              name="icon-[tabler--chevron-down]"
              class="h-4 w-4 ml-auto opacity-60 transition-transform group-open:rotate-180"
            />
          )}
        </h2>
      </summary>
      <div class="card-body gap-4 p-4 pt-4">{children}</div>
    </details>
  );
}

// Schalter für feste und freie Felder in der Kopfzeile (Popover wie die Filter in /members).
// Checkboxen liegen außerhalb des <form>: form= bindet sie. Gesperrte (gefüllte) Felder sind disabled und
// schicken ihren Wert über ein verstecktes Feld mit, sonst gälten sie beim Speichern als abgewählt.
function FieldConfigurator({
  formId,
  values,
  canConfigure,
}: {
  formId: string;
  values?: Partial<InventoryFieldValues>;
  canConfigure?: boolean;
}) {
  const id = "fields-popover";
  const locks = values?.fieldLocks ?? {};
  const row = (
    key: string,
    name: string,
    value: string,
    label: string,
    desc: string,
    checked: boolean,
    free = false,
  ) => {
    const lock = locks[key];
    return (
      <label class="flex items-start gap-3 min-h-11 py-1 cursor-pointer">
        <input
          type="checkbox"
          class="toggle toggle-primary mt-0.5"
          name={name}
          value={value}
          checked={checked}
          form={formId}
          disabled={Boolean(lock)}
          data-key={key}
          data-free={free ? "1" : undefined}
          onchange="fieldToggled(this)"
        />
        {lock && checked && <input type="hidden" name={name} value={value} form={formId} />}
        <span class="flex flex-col">
          <span class="font-medium">{label}</span>
          <span class="text-xs opacity-70 flex items-center gap-1">
            {lock && <Icon name="icon-[tabler--lock]" class="h-3.5 w-3.5 shrink-0" />}
            {lock ?? desc}
          </span>
        </span>
      </label>
    );
  };
  return (
    <div class="inline-block">
      <HeaderAction
        icon="icon-[tabler--settings]"
        label={t("inventory.form.configureFields")}
        attrs={{ popovertarget: id }}
      />
      <div
        id={id}
        popover="auto"
        class="qrf-popup qrf-editor bg-base-100 border border-base-300 rounded-box shadow-lg p-4 m-0 w-96 max-w-full"
      >
        <span
          data-arrow
          class="absolute -top-[7px] size-3 rotate-45 border-t border-l border-base-300 bg-base-100 max-sm:hidden"
          aria-hidden="true"
        />
        <h3 class="font-bold mb-2">{t("inventory.form.configureFields")}</h3>
        <div class="max-sm:max-h-none max-h-[60dvh] overflow-y-auto">
          {INVENTORY_FIELDS.map((f) =>
            row(
              f,
              "enabledFields",
              f,
              t(`inventory.field.${f}`),
              t(`inventory.field.desc.${f}`),
              hasField(values?.enabledFieldsList, f),
            ),
          )}
          {(values?.freeDefs ?? []).map((d) =>
            row(
              d.id,
              "freeFields",
              d.id,
              `${d.name}${d.archived ? ` (${t("inventory.fields.archived")})` : ""}`,
              tDynamic("inventory.fields.type", d.type),
              values?.freeRaw?.[d.id] !== undefined,
              true,
            ),
          )}
        </div>
        {canConfigure && (
          <div class="mt-2 flex flex-col">
            <a
              href="/inventory?view=fields"
              target="_blank"
              rel="noopener"
              class="btn btn-ghost justify-start gap-2 min-h-11"
            >
              <Icon name="icon-[tabler--settings]" class="h-5 w-5" />
              {t("inventory.form.manageFields")}
            </a>
          </div>
        )}
        <div class="mt-3 sm:hidden">
          <button
            type="button"
            class="btn btn-primary w-full min-h-11"
            popovertarget={id}
            popovertargetaction="hide"
          >
            {t("common.done")}
          </button>
        </div>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function(){
          var pop=document.getElementById('${id}'), btn=document.querySelector('button[popovertarget="${id}"]');
          // Popup unter dem Button; der Zeiger zeigt auf die Button-Mitte (unter sm: Bottom-Sheet per CSS).
          function place(){
            if(!pop.matches(':popover-open')) return;
            if(window.innerWidth<640){ pop.removeAttribute('style'); return; } // Bottom-Sheet per CSS
            var r=btn.getBoundingClientRect(), m=4;
            pop.style.position='fixed'; pop.style.inset='auto';
            pop.style.top=(r.bottom+8)+'px';
            var left=Math.max(m,Math.min(r.left,window.innerWidth-pop.offsetWidth-m));
            pop.style.left=left+'px';
            var a=pop.querySelector('[data-arrow]');
            if(a) a.style.left=Math.max(8,Math.min(pop.offsetWidth-20,r.left+r.width/2-left-6))+'px';
          }
          pop.addEventListener('toggle',function(e){ if(e.newState==='open') place(); });
          ['scroll','resize'].forEach(function(ev){ window.addEventListener(ev,place,{capture:true,passive:true}); }); // folgt dem Button beim Scrollen
        })();
      `,
        }}
      />
    </div>
  );
}

export function InventoryFormFields({
  values,
  errors,
  assignedMemberName,
  assignments,
}: {
  values?: Partial<InventoryFieldValues>;
  errors?: Record<string, string>;
  assignedMemberName?: string;
  assignments?: AssignmentInput[];
}) {
  const v = values ?? {};
  const quantity = Number(v.quantity) || 1;
  return (
    <>
      {(errors?.enabledFields || errors?.freeFields) && (
        <div class="text-error text-sm">
          {errors.enabledFields} {errors.freeFields}
        </div>
      )}

      <div class="lg:columns-2 gap-4 [&>*]:break-inside-avoid [&>*]:mb-4">
        <div class="card card-border bg-base-100 border-base-300">
          <div class="card-body gap-4 p-4">
            <h2 class="font-semibold flex items-center gap-2">
              <Icon name="icon-[tabler--info-circle]" class="h-5 w-5 opacity-60" />
              {t("inventory.section.master")}
            </h2>
            <Field label={t("inventory.form.name")} required>
              <input
                type="text"
                name="name"
                value={v.name ?? ""}
                class={`input w-full${errors?.name ? " input-error" : ""}`}
                placeholder={t("inventory.form.name")}
              />
              {errors?.name && <span class="text-error text-sm mt-1">{errors.name}</span>}
            </Field>

            <div data-field="quantity" data-section="quantity">
              <Field label={t("inventory.form.quantity")} class="max-w-40">
                <input
                  type="number"
                  id="inventory-quantity"
                  name="quantity"
                  min="1"
                  value={v.quantity ?? "1"}
                  oninput="updateInventoryFormVisibility()"
                  class={`input w-full${errors?.quantity ? " input-error" : ""}`}
                  placeholder={t("inventory.form.quantity")}
                />
                {errors?.quantity && <span class="text-error text-sm mt-1">{errors.quantity}</span>}
              </Field>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label={t("inventory.form.commissionedAt")}>
                <input
                  type="date"
                  name="commissionedAt"
                  value={v.commissionedAt ?? ""}
                  class="input w-full"
                />
              </Field>
              <Field
                label={t("inventory.form.purchasePrice")}
                after={
                  <span
                    class="block text-xs opacity-60 mt-1"
                    data-field="quantity"
                    data-show-batch="true"
                  >
                    {t("inventory.form.quantityTotalHint")}
                  </span>
                }
              >
                <input
                  type="text"
                  inputmode="decimal"
                  name="purchasePrice"
                  value={v.purchasePrice ?? ""}
                  class={`input w-full${errors?.purchasePrice ? " input-error" : ""}`}
                  placeholder={t("inventory.form.purchasePrice")}
                />
                {errors?.purchasePrice && (
                  <span class="text-error text-sm mt-1">{errors.purchasePrice}</span>
                )}
              </Field>
            </div>

            <Field label={t("inventory.form.notes")}>
              <textarea
                name="notes"
                class="textarea w-full"
                rows={3}
                placeholder={t("inventory.form.notes")}
              >
                {v.notes ?? ""}
              </textarea>
            </Field>

            <TagInput tags={v.tagsList} />
          </div>
        </div>

        <SectionCard field="numbers" open={Boolean(v.numbersList?.length || errors?.numbers)}>
          <NumberListField
            name="numbers"
            label={t("inventory.form.inventoryNumbers")}
            labelSingle={t("inventory.form.inventoryNumber")}
            placeholder={t("inventory.form.inventoryNumbersPlaceholder")}
            placeholderSingle={t("inventory.form.inventoryNumberPlaceholder")}
            values={v.numbersList}
            quantity={quantity}
            error={errors?.numbers}
          />
        </SectionCard>

        <SectionCard field="serials" open={Boolean(v.serialsList?.length || errors?.serials)}>
          <NumberListField
            name="serials"
            label={t("inventory.form.serialNumbers")}
            labelSingle={t("inventory.form.serialNumber")}
            placeholder={t("inventory.form.serialNumbersPlaceholder")}
            placeholderSingle={t("inventory.form.serialNumberPlaceholder")}
            values={v.serialsList}
            quantity={quantity}
            error={errors?.serials}
          />
        </SectionCard>

        {(v.freeDefs ?? []).map((d) => {
          const active = v.freeRaw?.[d.id] !== undefined;
          const val = v.freeRaw?.[d.id] ?? "";
          const label = `${d.name}${d.archived ? ` (${t("inventory.fields.archived")})` : ""}`;
          return (
            <div data-section={d.id} class={active ? "" : "hidden"}>
              <Field label={label} floating={d.type !== "date"}>
                {d.type === "boolean" || d.type === "select" ? (
                  <select name={`ff_${d.id}`} class="select w-full">
                    <option value=""></option>
                    {d.type === "boolean" ? (
                      <>
                        <option value="1" selected={val === "1"}>
                          {t("common.yes")}
                        </option>
                        <option value="0" selected={val === "0"}>
                          {t("common.no")}
                        </option>
                      </>
                    ) : (
                      [
                        ...(d.options ?? []),
                        ...(val && !(d.options ?? []).includes(val) ? [val] : []),
                      ].map((o) => (
                        <option value={o} selected={val === o}>
                          {o}
                        </option>
                      ))
                    )}
                  </select>
                ) : (
                  <input
                    type={d.type === "date" ? "date" : "text"}
                    inputmode={d.type === "number" ? "decimal" : undefined}
                    name={`ff_${d.id}`}
                    value={val}
                    class="input w-full"
                    placeholder={label}
                  />
                )}
              </Field>
            </div>
          );
        })}

        <SectionCard
          field="inspection"
          open={Boolean(v.inspectionRows?.length || errors?.inspections)}
        >
          {errors?.inspections && <span class="text-error text-sm">{errors.inspections}</span>}
          <datalist id="inspection-names">
            {(v.inspectionSuggestions ?? []).map((sug) => (
              <option value={sug.name} data-interval={sug.intervalMonths ?? ""} />
            ))}
          </datalist>
          <div id="inspection-rows" class="space-y-3">
            {(v.inspectionRows ?? []).map((r, i) => (
              <InspectionRowFields row={r} error={v.inspectionErrors?.[i]} />
            ))}
          </div>
          <template id="inspection-row-template">
            <InspectionRowFields row={{ id: "", name: "", interval: "", last: "", due: "" }} />
          </template>
          <button type="button" class="btn btn-sm" onclick="addInspectionRow()">
            {t("inventory.form.addInspection")}
          </button>
          <script dangerouslySetInnerHTML={{ __html: INSPECTION_ROWS_SCRIPT }} />
        </SectionCard>

        <SectionCard field="location">
          <Field label={t("inventory.form.locationText")}>
            <input
              type="text"
              name="locationText"
              value={v.locationText ?? ""}
              class="input w-full"
              placeholder={t("inventory.form.locationText")}
            />
          </Field>
          <LocationPicker
            value={v.coordinates ?? ""}
            error={errors?.coordinates}
            labels={{
              coordinates: t("inventory.form.coordinates"),
              hint: t("inventory.form.coordinatesHint"),
              geoError: t("inventory.form.geoError"),
              useLocation: t("inventory.form.useLocation"),
              resetView: t("map.resetView"),
              attribution: t("inventory.map.attribution"),
              mapAria: t("inventory.form.mapAria"),
              apply: t("inventory.form.applyCoordinates"),
            }}
          />
        </SectionCard>

        <SectionCard field="assignments" open={Boolean(v.assignedMemberId || assignments?.length)}>
          <MemberPickerFields memberId={v.assignedMemberId} memberName={assignedMemberName} />
          <BatchAssignmentFields assignments={assignments ?? []} />
        </SectionCard>
      </div>

      <script dangerouslySetInnerHTML={{ __html: FORM_TOGGLE_SCRIPT }} />
    </>
  );
}

// ── Data access ──────────────────────────────────────────────────────────────

async function fetchItems(): Promise<ItemWithRelations[]> {
  return db.query.inventoryItems.findMany({
    with: {
      tags: true,
      numbers: true,
      serials: true,
      inspections: true,
      fieldValues: { with: { fieldDef: true } },
      assignments: { with: { member: { with: { person: true } } } },
    },
    orderBy: (items, { asc }) => [asc(items.name)],
  });
}

async function fetchItem(id: string): Promise<ItemWithRelations | undefined> {
  return db.query.inventoryItems.findFirst({
    where: eq(inventoryItems.id, id),
    with: {
      tags: true,
      numbers: true,
      serials: true,
      inspections: true,
      fieldValues: { with: { fieldDef: true } },
      assignments: { with: { member: { with: { person: true } } } },
    },
  });
}

// Resolves a submitted assignment list (memberId/quantity only) back to display
// names, for re-rendering the batch chip list after a validation error.
async function resolveAssignmentNames(
  assignments: { memberId: string; quantity: number }[],
): Promise<AssignmentInput[]> {
  if (assignments.length === 0) return [];
  const rows = await db.query.members.findMany({ with: { person: true } });
  const byId = new Map(rows.map((m: any) => [m.id, `${m.person.firstName} ${m.person.lastName}`]));
  return assignments.map((a) => ({ ...a, name: byId.get(a.memberId) ?? "" }));
}

// Vorschläge fürs Namens-<datalist>: Vorlagen (mit Standardintervall) plus bereits an Posten verwendete Namen.
async function inspectionSuggestions(): Promise<{ name: string; intervalMonths: number | null }[]> {
  const templates =
    (await db.query.inventoryInspectionTemplates.findMany()) as (typeof inventoryInspectionTemplates.$inferSelect)[];
  const used = (await db.query.inventoryInspections.findMany({ columns: { name: true } })) as {
    name: string;
  }[];
  const byName = new Map<string, { name: string; intervalMonths: number | null }>();
  for (const u of used) byName.set(u.name.toLowerCase(), { name: u.name, intervalMonths: null });
  for (const tpl of templates)
    byName.set(tpl.name.toLowerCase(), {
      name: tpl.name,
      intervalMonths: tpl.defaultIntervalMonths,
    });
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// Freie Felder fürs Formular: aktive (nicht archivierte oder am Posten schon vorhandene) Definitionen plus aktuelle Rohwerte.
async function withFree(
  values: Partial<InventoryFieldValues>,
  itemId?: string,
): Promise<Partial<InventoryFieldValues>> {
  const defs = (await db.query.inventoryFieldDefs.findMany({
    orderBy: (d: any, { asc }: any) => [asc(d.name)],
  })) as FreeDef[];
  let raw = values.freeRaw;
  if (!raw && itemId) {
    const rows = await db.query.inventoryFieldValues.findMany({
      where: eq(inventoryFieldValues.inventoryItemId, itemId),
    });
    raw = Object.fromEntries(rows.map((r: any) => [r.fieldDefId, r.value ?? ""]));
  }
  raw ??= {};
  let inspectionRows = values.inspectionRows;
  if (!inspectionRows && itemId) {
    const rows = (await db.query.inventoryInspections.findMany({
      where: eq(inventoryInspections.inventoryItemId, itemId),
    })) as Inspection[];
    inspectionRows = rows
      .sort((a, b) => a.name.localeCompare(b.name, "de"))
      .map((r) => ({
        id: r.id,
        name: r.name,
        interval: r.intervalMonths ? String(r.intervalMonths) : "",
        last: r.inspectedAt ?? "",
        due: r.dueDate ?? "",
      }));
  }
  return {
    ...values,
    freeRaw: raw,
    freeDefs: defs.filter((d) => !d.archived || raw![d.id] !== undefined),
    inspectionRows: inspectionRows ?? [],
    inspectionSuggestions: await inspectionSuggestions(),
  };
}

// Abgeschickte freie Felder gegen ihre Definitionen prüfen. stored = bisherige Wertezeilen des Postens (nur beim Bearbeiten):
// ein Feld mit gespeichertem Wert lässt sich nur abwählen, wenn es vorher geleert wurde; archivierte Felder sind nur noch bei Bestandsposten wählbar.
async function resolveFree(
  values: InventoryFieldValues,
  stored: { fieldDefId: string; value: string | null }[] = [],
): Promise<{ rows: { fieldDefId: string; value: string | null }[]; error?: string }> {
  const raw = values.freeRaw ?? {};
  const defs = (await db.query.inventoryFieldDefs.findMany()) as FreeDef[];
  const byId = new Map(defs.map((d) => [d.id, d]));
  const had = new Set(stored.map((r) => r.fieldDefId));
  const rows: { fieldDefId: string; value: string | null }[] = [];
  const invalid: string[] = [];
  for (const [id, rawValue] of Object.entries(raw)) {
    const def = byId.get(id);
    if (!def || (def.archived && !had.has(id))) continue;
    const res = normalizeFieldValue(def.type as FieldDefType, def.options, rawValue);
    if (res.error) invalid.push(def.name);
    else rows.push({ fieldDefId: id, value: res.value });
  }
  if (invalid.length > 0)
    return { rows, error: t("inventory.form.freeFieldInvalid", { fields: invalid.join(", ") }) };
  const locked = stored
    .filter((r) => r.value != null && raw[r.fieldDefId] === undefined)
    .map((r) => byId.get(r.fieldDefId)?.name ?? "");
  for (const r of stored)
    if (r.value != null && raw[r.fieldDefId] === undefined) raw[r.fieldDefId] = r.value;
  if (locked.length > 0)
    return { rows, error: t("inventory.form.freeFieldLocked", { fields: locked.join(", ") }) };
  return { rows };
}

// Sperrgründe fürs Bearbeiten: feste Felder über isFieldEmpty, freie Felder mit gespeichertem Wert. Server prüft beim Speichern weiter.
async function fieldLocks(item: ItemWithRelations): Promise<Record<string, string>> {
  const li = await db.query.lendingItems.findFirst({
    where: eq(lendingItems.inventoryItemId, item.id),
  });
  const openLoan = li
    ? await db.query.lendingLoans.findFirst({
        where: and(eq(lendingLoans.lendingItemId, li.id), isNull(lendingLoans.returnedAt)),
      })
    : undefined;
  const counts = {
    numbers: item.numbers.length,
    serials: item.serials.length,
    inspection: item.inspections.length,
    assignments: item.assignments.length,
  };
  const state = {
    quantity: item.quantity,
    retiredQuantity: item.retiredQuantity,
    ...counts,
    assignments: counts.assignments,
    locationText: item.locationText,
    latitude: item.latitude,
    longitude: item.longitude,
    inspections: counts.inspection,
    activeLoans: openLoan ? 1 : 0,
  };
  const locks: Record<string, string> = {};
  for (const f of INVENTORY_FIELDS) {
    if (!hasField(item.enabledFields, f) || isFieldEmpty(f, state)) continue;
    const n = f === "inspection" ? counts.inspection : counts[f as keyof typeof counts];
    locks[f] = tDynamic(
      "inventory.lock",
      f === "quantity" && item.quantity <= 1 ? "quantityBusy" : f,
      { n: n ?? 0 },
    );
  }
  for (const fv of (item.fieldValues ?? []) as { fieldDefId: string; value: string | null }[])
    if (fv.value != null) locks[fv.fieldDefId] = t("inventory.lock.free");
  return locks;
}

// ── Routes ───────────────────────────────────────────────────────────────────

// GET /inventory — list, tag checkbox-dropdown (OR) + archive toggle.
// Loads everything and filters in JS, same reasoning as donations.tsx: the full
// set is small and the tag filter needs the joined tags anyway.
inventoryRoutes.get("/", requireAuth("inventory:read"), async (c) => {
  const user = c.get("user")!;
  const q = c.req.query();
  const canConfigure = user.permissions.has("inventory:configure");
  if (canConfigure && q.view === "fields") return renderFieldList(c);
  if (canConfigure && q.view === "templates") return renderItemTemplateList(c);
  const tagFilter = c.req.queries("tag") ?? [];
  const inspectionFilter = c.req.queries("inspection") ?? [];
  const dueFilter = parseMulti(c.req.queries("due"), ["overdue", "soon"]);
  const search = (q.q ?? "").trim();
  const canSeeLending = canReadLending(user.permissions as Set<string>);
  const canLend = user.permissions.has("lending:manage");
  const statusFilter = parseMulti(
    c.req.queries("status"),
    canSeeLending ? ["active", "lendable", "retired"] : ["active", "retired"],
  );
  const noCoordsOnly = q.nocoords === "1"; // Link „N Posten ohne Koordinaten“ der Karte

  const all = await fetchItems();

  // Verleihstatus pro Item (nur mit lending:read): lending_items-Id + Verfügbarkeit heute.
  const lendingByItem = new Map<
    string,
    { id: string; available: number; publicRequestable: boolean }
  >();
  if (canSeeLending) {
    const today = new Date().toISOString().slice(0, 10);
    const byId = new Map(all.map((item) => [item.id, item]));
    const lendingRows = await db.query.lendingItems.findMany({ with: { loans: true } });
    for (const row of lendingRows) {
      const item = byId.get(row.inventoryItemId);
      if (item)
        lendingByItem.set(item.id, {
          id: row.id,
          available: availableQuantity(item, row.loans, today),
          publicRequestable: row.publicRequestable,
        });
    }
  }
  const allTags = [...new Set(all.flatMap((item) => item.tags.map((t) => t.tag)))].sort((a, b) =>
    a.localeCompare(b, "de"),
  );

  const inspectionNames = distinctInspectionNames(all.flatMap((item) => item.inspections));
  const today = new Date().toISOString().slice(0, 10);
  const soonEnd = dueSoonEnd(today);
  const wantedNames = new Set(inspectionFilter.map((n) => n.toLowerCase()));

  const filtered = all.filter((item) => {
    // Ohne Auswahl: alle nicht ausgemusterten Posten.
    const itemState = itemStatus(item, lendingByItem.has(item.id));
    if (statusFilter.length === 0 ? itemState === "retired" : !statusFilter.includes(itemState))
      return false;
    if (inspectionFilter.length > 0 || dueFilter.length > 0) {
      const candidates = item.inspections.filter(
        (r) => wantedNames.size === 0 || wantedNames.has(r.name.toLowerCase()),
      );
      const matches = (r: Inspection) =>
        dueFilter.length === 0 ||
        (r.dueDate != null &&
          ((dueFilter.includes("overdue") && r.dueDate < today) ||
            (dueFilter.includes("soon") && r.dueDate >= today && r.dueDate <= soonEnd)));
      if (!candidates.some(matches)) return false;
    }
    if (!matchesTagFilter(item.tags, tagFilter)) return false;
    if (
      noCoordsOnly &&
      !(
        hasField(item.enabledFields, "location") &&
        (item.latitude == null || item.longitude == null)
      )
    )
      return false;
    if (search) {
      const needle = search.toLowerCase();
      const hay = [
        item.name,
        ...item.serials.map((n) => n.serial),
        ...item.numbers.map((n) => n.number),
        item.locationText ?? "",
        ...(item.fieldValues ?? [])
          .filter((fv) => fv.fieldDef.type === "text" || fv.fieldDef.type === "select")
          .map((fv) => fv.value ?? ""),
      ];
      if (!hay.some((h) => h.toLowerCase().includes(needle))) return false;
    }
    return true;
  });

  const { page: reqPage, pageSize } = parsePagination(q);
  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.min(reqPage, totalPages);
  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const pageUrl = (p: number) =>
    buildListUrl(
      "/inventory",
      {
        q: search,
        tag: tagFilter,
        inspection: inspectionFilter,
        due: dueFilter,
        status: statusFilter,
        nocoords: noCoordsOnly ? "1" : undefined,
        pageSize,
      },
      { page: p },
    );

  return c.html(
    <Layout title={t("inventory.title")} user={user}>
      <PageHeader
        title={
          <span class="flex items-center [&_details]:min-w-0">
            {inventoryTitle("stock", canConfigure)}
            <HelpLink
              href="/help/inventory?from=/inventory#flow"
              label={t("help.inventory.aria.context")}
            />
          </span>
        }
        actions={
          <>
            <HeaderAction
              icon="icon-[tabler--map-2]"
              label={t("inventory.map.toMap")}
              href={buildListUrl("/inventory/map", { tag: tagFilter })}
            />
            {user.permissions.has("import:run") && (
              <HeaderAction
                icon="icon-[tabler--upload]"
                label={t("import.action")}
                href="/import?kind=inventory"
              />
            )}
            {user.permissions.has("inventory:manage") && (
              <HeaderAction
                variant="primary"
                icon="icon-[tabler--plus]"
                label={t("inventory.newItem")}
                href="/inventory/new"
                class="btn-primary"
              />
            )}
          </>
        }
      />

      <PageSearch
        name="q"
        action="/inventory"
        label={t("inventory.tabs.stock")}
        value={search}
        hidden={[
          ...tagFilter.map((v): [string, string] => ["tag", v]),
          ...inspectionFilter.map((v): [string, string] => ["inspection", v]),
          ...dueFilter.map((v): [string, string] => ["due", v]),
          ...statusFilter.map((v): [string, string] => ["status", v]),
          ...(noCoordsOnly ? [["nocoords", "1"] as [string, string]] : []),
        ]}
      />
      <FilterDialog
        navbar
        id="inventory-filter-dialog"
        hidden={[
          ...(search ? [["q", search] as [string, string]] : []),
          ...(noCoordsOnly ? [["nocoords", "1"] as [string, string]] : []),
        ]}
        labels={{ ...navFilterLabels(), title: t("inventory.filter.title") }}
        sections={[
          {
            type: "chips",
            param: "due",
            title: t("inventory.filter.due"),
            selected: dueFilter,
            options: [
              { value: "overdue", label: t("inventory.filter.dueOverdue"), tone: "btn-error" },
              { value: "soon", label: t("inventory.filter.dueSoon"), tone: "btn-warning" },
            ],
          },
          {
            type: "chips",
            param: "status",
            title: t("inventory.table.status"),
            selected: statusFilter,
            options: [
              { value: "active", label: t("inventory.status.active"), tone: "btn-success" },
              ...(canSeeLending
                ? [{ value: "lendable", label: t("inventory.status.lendable"), tone: "btn-info" }]
                : []),
              { value: "retired", label: t("inventory.status.retired"), tone: "btn-neutral" },
            ],
          },
          {
            type: "list",
            compact: true,
            param: "tag",
            title: t("inventory.table.tags"),
            options: allTags.map((tag) => ({ value: tag, label: tag })),
            selected: tagFilter,
          },
          inspectionNames.length <= 6
            ? {
                type: "chips" as const,
                param: "inspection",
                title: t("inventory.filter.inspection"),
                options: inspectionNames.map((n) => ({ value: n, label: n })),
                selected: inspectionFilter,
              }
            : {
                type: "list" as const,
                compact: true,
                param: "inspection",
                title: t("inventory.filter.inspection"),
                options: inspectionNames.map((n) => ({ value: n, label: n })),
                selected: inspectionFilter,
              },
        ]}
      />

      {(() => {
        const cur = {
          q: search,
          tag: tagFilter,
          inspection: inspectionFilter,
          due: dueFilter,
          status: statusFilter,
          nocoords: noCoordsOnly ? "1" : undefined,
          pageSize,
        };
        const without = (k: keyof typeof cur, v?: string) =>
          buildListUrl("/inventory", cur, {
            [k]: Array.isArray(cur[k]) ? (cur[k] as string[]).filter((x) => x !== v) : undefined,
          });
        const dueLabel = (v: string) =>
          v === "overdue" ? t("inventory.filter.dueOverdue") : t("inventory.filter.dueSoon");
        const chips: [string, string][] = [
          ...tagFilter.map((v): [string, string] => [
            `${t("inventory.table.tags")}: ${v}`,
            without("tag", v),
          ]),
          ...inspectionFilter.map((v): [string, string] => [
            `${t("inventory.filter.inspection")}: ${v}`,
            without("inspection", v),
          ]),
          ...dueFilter.map((v): [string, string] => [dueLabel(v), without("due", v)]),
          ...statusFilter.map((v): [string, string] => [
            tDynamic("inventory.status", v),
            without("status", v),
          ]),
        ];
        return (
          chips.length > 0 && (
            <div class="flex flex-wrap items-center gap-2 mb-4">
              {chips.map(([label, href]) => (
                <a
                  href={href}
                  class="badge badge-primary badge-outline gap-1 py-3"
                  aria-label={`${label} – ${t("common.reset")}`}
                >
                  {label}
                  <Icon name="icon-[tabler--x]" class="w-3 h-3" />
                </a>
              ))}
            </div>
          )
        );
      })()}

      <div id="inventory-results">
        {pageItems.length === 0 ? (
          <p class="text-center opacity-50 py-8">{t("inventory.table.empty")}</p>
        ) : (
          <div class="overflow-x-auto">
            <table class="table table-zebra table-cards w-full">
              <thead>
                <tr>
                  <th>{t("inventory.table.name")}</th>
                  <th>{t("inventory.table.tags")}</th>
                  <th class="hidden md:table-cell">{t("inventory.table.dueDate")}</th>
                  <th class="hidden lg:table-cell">{t("inventory.table.location")}</th>
                  <th>{t("inventory.table.status")}</th>
                  <th class="hidden md:table-cell">{t("inventory.table.quantity")}</th>
                  {canLend && <th></th>}
                </tr>
              </thead>
              <tbody>
                {pageItems.map((item) => {
                  const open = item.inspections
                    .filter((r) => r.dueDate)
                    .sort(
                      (a, b) =>
                        a.dueDate!.localeCompare(b.dueDate!) || a.name.localeCompare(b.name, "de"),
                    );
                  const due = open[0];
                  const lending = lendingByItem.get(item.id);
                  const status = itemStatus(item, !!lending);
                  return (
                    <tr
                      key={item.id}
                      class="cursor-pointer hover"
                      onclick={rowClick(`/inventory/${item.id}`, true)}
                    >
                      <td data-label={t("inventory.table.name")}>
                        <RowLink href={`/inventory/${item.id}`} ret>
                          {item.name}
                        </RowLink>
                      </td>
                      <td
                        data-label={t("inventory.table.tags")}
                        data-empty={item.tags.length === 0 || undefined}
                      >
                        <div class="flex flex-wrap gap-1">
                          <TagBadges compact tags={item.tags.map((tg) => tg.tag)} />
                        </div>
                      </td>
                      <td
                        data-label={t("inventory.table.dueDate")}
                        data-empty={!due || undefined}
                        class="hidden md:table-cell"
                      >
                        {due ? (
                          <span class={due.dueDate! < today ? "text-error font-semibold" : ""}>
                            {formatDate(due.dueDate!)} <span class="opacity-60">{due.name}</span>
                          </span>
                        ) : (
                          "—"
                        )}
                        {open.length > 1 && (
                          <span class="badge badge-ghost badge-sm ml-1">+{open.length - 1}</span>
                        )}
                      </td>
                      <td
                        data-label={t("inventory.table.location")}
                        data-empty={!item.locationText || undefined}
                        class="hidden lg:table-cell"
                      >
                        {item.locationText || "—"}
                      </td>
                      <td data-label={t("inventory.table.status")}>
                        {status === "retired" && (
                          <span class="badge badge-neutral badge-sm">
                            {t("inventory.status.retired")}
                          </span>
                        )}
                        {status === "lendable" && (
                          <span class="badge badge-info badge-sm">
                            {t("inventory.status.lendable")}
                          </span>
                        )}
                        {status === "active" && (
                          <span class="badge badge-success badge-sm">
                            {t("inventory.status.active")}
                          </span>
                        )}
                        {lending?.publicRequestable && (
                          <span class="badge badge-ghost badge-sm ml-1">
                            {t("lend.form.publicBadge")}
                          </span>
                        )}
                      </td>
                      <td data-label={t("inventory.table.quantity")} class="hidden md:table-cell">
                        {lending ? (
                          <span
                            class={`badge badge-sm ${lending.available <= 0 ? "badge-warning" : "badge-outline"}`}
                          >
                            {t("inventory.lending.available", { count: lending.available })}
                          </span>
                        ) : (
                          item.quantity > 1 && (
                            <span class="badge badge-outline badge-sm">
                              {item.quantity - item.retiredQuantity}
                            </span>
                          )
                        )}
                      </td>
                      {canLend && (
                        <td>
                          {lending && !item.retiredAt && (
                            <a
                              href={`/inventory/lending/loans/new?item=${lending.id}`}
                              class="btn btn-ghost btn-sm"
                              onclick="event.stopPropagation()"
                            >
                              {t("inventory.lending.lend")}
                            </a>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          countLabel={t("inventory.table.count", { count: totalCount })}
          page={page}
          totalPages={totalPages}
          pageUrl={pageUrl}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          pageSizeStorageKey="inventory_pageSize"
        />
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function() {
          const saved = localStorage.getItem('inventory_pageSize');
          const url = new URL(window.location.href);
          if (saved && !url.searchParams.has('pageSize')) {
            url.searchParams.set('pageSize', saved);
            url.searchParams.set('page', '1');
            window.location.replace(url.toString());
          }
        })();
      `,
        }}
      />
    </Layout>,
  );
});

// Erste Schreibweise je Prüfart-Name, ohne Beachtung der Groß-/Kleinschreibung, alphabetisch.
function distinctInspectionNames(rows: { name: string }[]): string[] {
  const byLower = new Map<string, string>();
  for (const r of rows)
    if (!byLower.has(r.name.toLowerCase())) byLower.set(r.name.toLowerCase(), r.name);
  return [...byLower.values()].sort((a, b) => a.localeCompare(b, "de"));
}

// Flat display list for an item's assignments — batch chip list and the single-
// item picker's selected name both read from this.
function assignmentDisplayList(item: ItemWithRelations): AssignmentInput[] {
  return item.assignments.map((a) => ({
    memberId: a.memberId,
    quantity: a.quantity,
    name: `${a.member.person.firstName} ${a.member.person.lastName}`,
  }));
}

type LendableField = {
  checked: boolean;
  editable: boolean;
  locked: boolean;
  error?: string;
  individualTracking: boolean;
  publicRequestable: boolean;
  publicDescription: string;
  maxRequestQuantity: number;
  timesRequired: boolean;
  requestLink?: string;
  errors?: { maxRequestQuantity?: string; publicDescription?: string };
  /** Verleihbarkeit fest vorgegeben (Einstieg aus dem Verleihformular); wird als lendableForced mitgeschickt. */
  forced?: boolean;
};

function lendableField(
  user: { permissions: Set<string> },
  checked: boolean,
  opts: {
    editable?: boolean;
    locked?: boolean;
    error?: string;
    individualTracking?: boolean;
    publicRequestable?: boolean;
    publicDescription?: string | null;
    maxRequestQuantity?: number;
    timesRequired?: boolean;
    requestLink?: string;
    errors?: { maxRequestQuantity?: string; publicDescription?: string };
    forced?: boolean;
  } = {},
): LendableField | undefined {
  if (!canReadLending(user.permissions as Set<string>)) return undefined;
  return {
    checked,
    editable: user.permissions.has("lending:manage") && (opts.editable ?? true),
    locked: (opts.locked ?? false) || (opts.forced ?? false),
    forced: opts.forced,
    error: opts.error,
    individualTracking: opts.individualTracking ?? false,
    publicRequestable: opts.publicRequestable ?? false,
    publicDescription: opts.publicDescription ?? "",
    maxRequestQuantity: opts.maxRequestQuantity ?? 0,
    timesRequired: opts.timesRequired ?? false,
    requestLink: opts.requestLink,
    errors: opts.errors,
  };
}

function InventoryForm({
  title,
  action,
  values,
  errors,
  formId,
  assignedMemberName,
  assignments,
  extraActions,
  lendable,
  cancelHref,
  canConfigure,
  returnTo,
}: {
  title: string;
  action: string;
  values?: Partial<InventoryFieldValues>;
  errors?: Record<string, string>;
  formId: string;
  assignedMemberName?: string;
  assignments?: AssignmentInput[];
  extraActions?: any;
  lendable?: LendableField;
  cancelHref?: string;
  canConfigure?: boolean;
  /** Nach dem Speichern dorthin zurück (siehe lib/return-to.ts). */
  returnTo?: string;
}) {
  return (
    <>
      <PageHeader
        title={title}
        backHref="/inventory"
        returnTo={returnTo}
        subtitle={t("common.requiredLegend")}
        actions={
          <>
            {extraActions}
            <FieldConfigurator formId={formId} values={values} canConfigure={canConfigure} />
            <FormActions formId={formId} cancelHref={cancelHref} />
          </>
        }
      />
      <form id={formId} method="post" action={action} class="space-y-4 max-w-5xl">
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
        <InventoryFormFields
          values={values}
          errors={errors}
          assignedMemberName={assignedMemberName}
          assignments={assignments}
        />
        {lendable && (
          <fieldset class="card card-border bg-base-100 border-base-300">
            <div class="card-body gap-4 p-4">
              <legend class="sr-only">{t("inventory.form.lendSection")}</legend>
              <div>
                <h2 class="font-semibold">{t("inventory.form.lendSection")}</h2>
                <p class="text-sm opacity-70">{t("inventory.form.lendSectionHint")}</p>
              </div>
              <label class="flex items-start gap-3 cursor-pointer pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  name="lendable"
                  value="1"
                  checked={lendable.checked}
                  disabled={!lendable.editable || lendable.locked}
                  onchange="document.getElementById('lendable-config').hidden=!this.checked"
                  class="toggle toggle-success mt-0.5"
                />
                <span class="flex flex-col">
                  <span class="font-medium">{t("inventory.form.lendable")}</span>
                  <span class="text-sm opacity-70">{t("inventory.form.lendableHint")}</span>
                </span>
              </label>
              {/* Gesperrte Checkbox wird nicht gesendet — Hidden-Feld hält den Wert, damit "gesetzt" nicht als Abwahl gilt. */}
              {lendable.editable && lendable.locked && (
                <input type="hidden" name="lendable" value="1" />
              )}
              {lendable.forced && <input type="hidden" name="lendableForced" value="1" />}
              {lendable.locked && (
                <p class="text-sm opacity-70">
                  {t(
                    lendable.forced
                      ? "inventory.form.lendableForced"
                      : "inventory.form.lendableLocked",
                  )}
                </p>
              )}
              {!lendable.editable && (
                <p class="text-sm opacity-70">{t("inventory.form.lendableReadonly")}</p>
              )}
              {lendable.error && <p class="text-error text-sm">{lendable.error}</p>}
              {lendable.editable && (
                <div id="lendable-config" hidden={!lendable.checked}>
                  <div class="flex flex-col gap-4 border-t border-base-300 pt-4">
                    <label class="flex items-start gap-3 cursor-pointer pointer-coarse:min-h-11">
                      <input
                        type="checkbox"
                        name="publicRequestable"
                        value="1"
                        checked={lendable.publicRequestable}
                        class="toggle toggle-success mt-0.5"
                        onchange="document.getElementById('public-description').hidden = !this.checked; document.getElementById('impressum-hint').hidden = !this.checked"
                      />
                      <span class="flex flex-col">
                        <span class="font-medium">{t("lend.form.publicRequestable")}</span>
                        <span class="text-sm opacity-70">
                          {t("lend.form.publicRequestableHint")}
                        </span>
                      </span>
                    </label>
                    <div
                      id="impressum-hint"
                      hidden={!lendable.publicRequestable}
                      class="empty:hidden"
                    >
                      <ImpressumHint />
                    </div>
                    {/* Server ignoriert maxRequestQuantity für individualTracking-Artikel (fix seit Anlage, siehe unten) — Feld dann gar nicht erst anzeigen. */}
                    {!lendable.individualTracking && (
                      <div data-field="quantity" data-show-batch="true">
                        <label class="flex items-start gap-3 cursor-pointer pointer-coarse:min-h-11">
                          <input
                            type="checkbox"
                            name="maxRequestLimited"
                            value="1"
                            checked={
                              lendable.maxRequestQuantity > 0 ||
                              Boolean(lendable.errors?.maxRequestQuantity)
                            }
                            class="toggle toggle-success mt-0.5"
                            onchange="document.getElementById('max-request-quantity').hidden = !this.checked"
                          />
                          <span class="font-medium">{t("lend.form.maxRequestQuantity")}</span>
                        </label>
                        <div
                          id="max-request-quantity"
                          hidden={
                            lendable.maxRequestQuantity <= 0 && !lendable.errors?.maxRequestQuantity
                          }
                          class="mt-2"
                        >
                          <Field
                            label={t("lend.form.maxRequestQuantity")}
                            class="max-w-40"
                            hint={t("lend.form.maxRequestQuantityHint")}
                            after={
                              lendable.errors?.maxRequestQuantity && (
                                <p class="text-error text-sm mt-1">
                                  {lendable.errors.maxRequestQuantity}
                                </p>
                              )
                            }
                          >
                            <input
                              type="number"
                              name="maxRequestQuantity"
                              min="1"
                              value={
                                lendable.maxRequestQuantity > 0
                                  ? String(lendable.maxRequestQuantity)
                                  : ""
                              }
                              placeholder=" "
                              class={`input w-full${lendable.errors?.maxRequestQuantity ? " input-error" : ""}`}
                            />
                          </Field>
                        </div>
                      </div>
                    )}
                    <script
                      dangerouslySetInnerHTML={{ __html: "updateInventoryFormVisibility()" }}
                    />
                    <label class="flex items-start gap-3 cursor-pointer pointer-coarse:min-h-11">
                      <input
                        type="checkbox"
                        name="timesRequired"
                        value="1"
                        checked={lendable.timesRequired}
                        class="toggle toggle-success mt-0.5"
                      />
                      <span class="flex flex-col">
                        <span class="font-medium">{t("lend.form.timesRequired")}</span>
                        <span class="text-sm opacity-70">{t("lend.form.timesRequiredHint")}</span>
                      </span>
                    </label>
                    {lendable.publicRequestable && lendable.requestLink && (
                      <div class="flex flex-col gap-1">
                        <span class="text-sm font-medium">{t("lend.form.requestLink")}</span>
                        <div class="flex items-center gap-2">
                          <input
                            type="text"
                            readonly
                            value={lendable.requestLink}
                            class="input input-sm flex-1"
                          />
                          <button
                            type="button"
                            class="btn min-h-11 min-w-11"
                            aria-label={t("common.copy")}
                            title={t("common.copy")}
                            onclick="navigator.clipboard.writeText(this.previousElementSibling.value)"
                          >
                            <Icon name="icon-[tabler--copy]" class="h-5 w-5 shrink-0" />
                            <span class="max-sm:hidden">{t("common.copy")}</span>
                          </button>
                        </div>
                      </div>
                    )}
                    <div
                      id="public-description"
                      hidden={!lendable.publicRequestable && !lendable.errors?.publicDescription}
                    >
                      <span class="text-sm font-medium">{t("lend.form.publicDescription")}</span>
                      <p class="text-sm opacity-70 mb-1">{t("lend.form.publicDescriptionHint")}</p>
                      <RichTextField
                        name="publicDescription"
                        value={lendable.publicDescription}
                        editable
                      />
                      <link rel="stylesheet" href="/css/trix.css" />
                      <script src="/js/trix.min.js"></script>
                      <script
                        dangerouslySetInnerHTML={{
                          __html:
                            'document.addEventListener("trix-file-accept",function(e){e.preventDefault()})',
                        }}
                      ></script>
                      {lendable.errors?.publicDescription && (
                        <p class="text-error text-sm mt-1">{lendable.errors.publicDescription}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </fieldset>
        )}
      </form>
    </>
  );
}

// GET /inventory/new — erst die Vorlagenauswahl, dann das Formular mit kopierten Vorgaben (?template=<id>, "none" = leer).
// Vorlagen sind nur Vorbelegung: am Posten bleibt keine Vorlagen-ID.
inventoryRoutes.get("/new", requireAuth("inventory:manage"), async (c) => {
  const user = c.get("user")!;
  const templateId = c.req.query("template");
  const returnTo = safeReturnTo(c.req.query("returnTo"));
  const forceLendable =
    Boolean(returnTo) && c.req.query("lendable") === "1" && user.permissions.has("lending:manage");
  // Auswahl-Parameter an Vorlagenwahl und Weiterleitungen durchreichen.
  const carry = (tpl?: string) => {
    const q = new URLSearchParams();
    if (tpl) q.set("template", tpl);
    if (returnTo) q.set("returnTo", returnTo);
    if (forceLendable) q.set("lendable", "1");
    return `/inventory/new${q.size ? `?${q}` : ""}`;
  };
  if (!templateId) {
    const templates = (
      await db.query.inventoryTemplates.findMany({
        with: { fieldDefs: { with: { fieldDef: true } }, inspections: true },
      })
    ).sort((a, b) => a.name.localeCompare(b.name, "de"));
    if (templates.length === 0) return c.redirect(carry("none"));
    const plural = (n: number, key: "fieldCount" | "inspectionCount") =>
      t(`inventory.new.${key}.${n === 1 ? "one" : "other"}`, { count: n });
    const card =
      "card card-border bg-base-100 border-base-300 hover:border-primary h-full sm:min-h-28 focus-visible:outline-2 focus-visible:outline-primary";
    return c.html(
      <Layout title={t("inventory.newItem")} user={user}>
        <PageHeader
          title={t("inventory.newItem")}
          backHref={returnTo ?? "/inventory"}
          subtitle={t("inventory.new.chooseHint")}
          actions={
            user.permissions.has("inventory:configure") && (
              <HeaderAction
                icon="icon-[tabler--settings]"
                label={t("inventory.new.manageTemplates")}
                href="/inventory?view=templates"
              />
            )
          }
        />
        <div
          id="template-choice"
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 2xl:max-w-6xl"
        >
          <a href={carry("none")} class={`${card} border-dashed`}>
            <div class="card-body p-4 sm:p-5 lg:p-6 flex-row items-start gap-3 sm:gap-4">
              <TagAvatar fallbackIcon="icon-[tabler--file]" />
              <div class="min-w-0 space-y-1 lg:space-y-1.5">
                <div class="font-medium lg:text-lg">{t("inventory.new.noTemplate")}</div>
                <p class="text-sm opacity-70 line-clamp-2 lg:line-clamp-3">
                  {t("inventory.new.noTemplateHint")}
                </p>
              </div>
            </div>
          </a>
          {templates.map((tpl) => {
            const fields =
              tpl.enabledFields.filter((f) => (INVENTORY_FIELDS as readonly string[]).includes(f))
                .length + tpl.fieldDefs.filter((d) => !d.fieldDef.archived).length;
            const counts = [
              fields && plural(fields, "fieldCount"),
              tpl.inspections.length && plural(tpl.inspections.length, "inspectionCount"),
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <a href={carry(tpl.id)} class={card}>
                <div class="card-body p-4 sm:p-5 lg:p-6 flex-row items-start gap-3 sm:gap-4">
                  <TagAvatar tag={tpl.name} />
                  <div class="min-w-0 space-y-1 lg:space-y-1.5">
                    <div class="font-medium lg:text-lg">{tpl.name}</div>
                    {tpl.description && (
                      <p class="text-sm opacity-70 line-clamp-2 lg:line-clamp-3">
                        {tpl.description}
                      </p>
                    )}
                    {counts && <p class="text-sm opacity-60">{counts}</p>}
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      </Layout>,
    );
  }

  let prefill: Partial<InventoryFieldValues> = {};
  if (templateId !== "none") {
    const tpl = await db.query.inventoryTemplates.findFirst({
      where: eq(inventoryTemplates.id, templateId),
      with: {
        fieldDefs: { with: { fieldDef: true } },
        inspections: { with: { inspectionTemplate: true } },
      },
    });
    if (!tpl) return c.redirect(carry());
    prefill = {
      enabledFieldsList: tpl.enabledFields.filter((f): f is InventoryField =>
        (INVENTORY_FIELDS as readonly string[]).includes(f),
      ),
      tagsList: [tpl.name],
      freeRaw: Object.fromEntries(
        tpl.fieldDefs.filter((d) => !d.fieldDef.archived).map((d) => [d.fieldDef.id, ""]),
      ),
      inspectionRows: tpl.inspections.map(({ inspectionTemplate: it }) => ({
        id: "",
        name: it.name,
        interval: it.defaultIntervalMonths ? String(it.defaultIntervalMonths) : "",
        last: "",
        due: "",
      })),
    };
  }
  // Ohne Vorlagen gibt es keine Auswahl, zu der Abbrechen zurückführen könnte (sie leitet wieder hierher um).
  const hasTemplates =
    (await db.query.inventoryTemplates.findMany({ columns: { id: true }, limit: 1 })).length > 0;
  return c.html(
    <Layout title={t("inventory.newItem")} user={user}>
      <InventoryForm
        canConfigure={user.permissions.has("inventory:configure")}
        title={t("inventory.newItem")}
        action="/inventory"
        formId="inventory-new-form"
        returnTo={returnTo}
        cancelHref={returnTo ?? (hasTemplates ? "/inventory/new" : "/inventory")}
        lendable={lendableField(user, forceLendable, { forced: forceLendable })}
        values={await withFree(prefill)}
      />
    </Layout>,
  );
});

// POST /inventory
inventoryRoutes.post("/", requireAuth("inventory:manage"), async (c) => {
  const user = c.get("user")!;
  const body = await c.req.parseBody({ all: true });
  const { values, errors } = parseInventoryFields(body);
  const tags = canonicalizeTags(parseTags(body, "tags"), await tagVocabulary());
  const numbers = hasField(values.enabledFieldsList, "numbers") ? parseList(body, "numbers") : [];
  const serials = hasField(values.enabledFieldsList, "serials") ? parseList(body, "serials") : [];
  const insertValues = toInsertValues(values);
  const { assignments, error: assignmentError } = resolveAssignments(
    values,
    insertValues.enabledFields,
    insertValues.quantity,
  );
  if (assignmentError) errors.assignments = assignmentError;
  const numbersError = await validateNumbers(numbers, insertValues.quantity);
  if (numbersError) errors.numbers = numbersError;
  const serialsError = validateSerials(serials, insertValues.quantity);
  if (serialsError) errors.serials = serialsError;
  const { rows: inspectionRows, errors: inspectionErrors } = hasField(
    values.enabledFieldsList,
    "inspection",
  )
    ? parseInspectionRows(body, new Date().toISOString().slice(0, 10))
    : { rows: [] as InspectionFormRow[], errors: {} as Record<number, InspectionRowError> };
  if (Object.keys(inspectionErrors).length > 0)
    errors.inspections = t("inventory.form.inspectionsInvalid");
  const free = await resolveFree(values);
  if (free.error) errors.freeFields = free.error;
  const wantsLendable = trimmed(body, "lendable") === "1";
  const canManageLending = user.permissions.has("lending:manage");
  const returnTo = safeReturnTo(trimmed(body, "returnTo"));
  const forced = canManageLending && wantsLendable && trimmed(body, "lendableForced") === "1";
  const publicRequestable = canManageLending && trimmed(body, "publicRequestable") === "1";
  const publicDescription =
    canManageLending && wantsLendable ? sanitizeRichText(trimmed(body, "publicDescription")) : "";
  const publicDescriptionError =
    publicDescription.length > PUBLIC_DESCRIPTION_MAX_LENGTH
      ? t("lend.form.publicDescriptionTooLong")
      : undefined;
  const timesRequired = canManageLending && trimmed(body, "timesRequired") === "1";
  let maxRequestQuantity = 0;
  let maxRequestQuantityError: string | undefined;
  if (canManageLending && wantsLendable && insertValues.quantity > 1) {
    const limited = trimmed(body, "maxRequestLimited") === "1";
    if (limited) maxRequestQuantity = Number(trimmed(body, "maxRequestQuantity"));
    if (
      limited &&
      (!Number.isInteger(maxRequestQuantity) ||
        maxRequestQuantity < 1 ||
        maxRequestQuantity > insertValues.quantity)
    )
      maxRequestQuantityError = t("lending.loans.error.invalidQuantity");
  }

  if (Object.keys(errors).length > 0 || maxRequestQuantityError || publicDescriptionError) {
    const assignmentNames = await resolveAssignmentNames(assignments);
    return c.html(
      <Layout title={t("inventory.newItem")} user={user}>
        <InventoryForm
          title={t("inventory.newItem")}
          action="/inventory"
          formId="inventory-new-form"
          returnTo={returnTo}
          cancelHref={returnTo}
          values={
            await withFree({
              ...values,
              tagsList: tags,
              numbersList: numbers,
              serialsList: serials,
              inspectionRows,
              inspectionErrors,
            })
          }
          errors={errors}
          assignedMemberName={assignmentNames[0]?.name}
          assignments={assignmentNames}
          lendable={lendableField(user, wantsLendable, {
            publicRequestable,
            publicDescription,
            maxRequestQuantity,
            timesRequired,
            forced,
            errors: {
              maxRequestQuantity: maxRequestQuantityError,
              publicDescription: publicDescriptionError,
            },
          })}
        />
      </Layout>,
      422,
    );
  }

  let newId = "";
  let newLendingItemId: string | undefined;
  try {
    ({ id: newId, lendingItemId: newLendingItemId } = await createItem({
      values: insertValues,
      tags,
      numbers,
      serials,
      inspections: inspectionRows,
      free: free.rows,
      assignments,
      // Serverseitig erzwungen: ohne lending:manage wird das Flag ignoriert, egal was gesendet wird.
      lending:
        wantsLendable && user.permissions.has("lending:manage")
          ? {
              publicRequestable,
              publicDescription: publicDescription || null,
              maxRequestQuantity,
              timesRequired,
            }
          : undefined,
    }));
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    if (isInspectionNameViolation(err))
      errors.inspections = t("inventory.form.inspectionError.duplicate");
    else errors.numbers = t("inventory.form.numberRace");
    const assignmentNames = await resolveAssignmentNames(assignments);
    return c.html(
      <Layout title={t("inventory.newItem")} user={user}>
        <InventoryForm
          canConfigure={user.permissions.has("inventory:configure")}
          title={t("inventory.newItem")}
          action="/inventory"
          formId="inventory-new-form"
          returnTo={returnTo}
          cancelHref={returnTo}
          values={
            await withFree({
              ...values,
              tagsList: tags,
              numbersList: numbers,
              serialsList: serials,
              inspectionRows,
              inspectionErrors,
            })
          }
          errors={errors}
          assignedMemberName={assignmentNames[0]?.name}
          assignments={assignmentNames}
          lendable={lendableField(user, wantsLendable, {
            publicRequestable,
            publicDescription,
            maxRequestQuantity,
            timesRequired,
            forced,
          })}
        />
      </Layout>,
      422,
    );
  }

  setFlash(c, t("inventory.flash.created"), "success");
  return c.redirect(returnTo ? fillReturnTo(returnTo, newLendingItemId) : `/inventory/${newId}`);
});

// GET /inventory/:id/edit — also where a completed inspection is recorded (no
// inline quick-action, see backlog doc: every date is free-form anyway).
function RetireAction({
  item,
  isBatch,
  availableToRetire,
  returnTo,
}: {
  item: ItemWithRelations;
  isBatch: boolean;
  availableToRetire: number;
  returnTo?: string;
}) {
  return item.retiredAt ? (
    <form
      method="post"
      action={withReturnTo(`/inventory/${item.id}/reactivate`, returnTo)}
      onsubmit={`return confirm('${t("inventory.reactivate.confirm")}')`}
    >
      <HeaderAction
        type="submit"
        icon="icon-[tabler--check]"
        label={t("inventory.reactivate.button")}
        class="btn-outline"
      />
    </form>
  ) : (
    <>
      <HeaderAction
        icon="icon-[tabler--ban]"
        label={t("inventory.retire.button")}
        class="btn-outline btn-warning"
        onclick="document.getElementById('retire-modal').showModal()"
      />
      <dialog id="retire-modal" class="modal">
        <div class="modal-box">
          <h3 class="font-bold text-lg">{t("inventory.retire.confirmTitle")}</h3>
          <p class="py-2 opacity-70">{t("inventory.retire.confirmBody", { name: item.name })}</p>
          <form
            method="post"
            action={withReturnTo(`/inventory/${item.id}/retire`, returnTo)}
            class="space-y-2"
          >
            {isBatch && (
              <Field label={t("inventory.retire.quantityLabel")}>
                <input
                  type="number"
                  name="retireQuantity"
                  min="1"
                  max={Math.max(1, availableToRetire)}
                  value={Math.max(1, availableToRetire)}
                  class="input w-full"
                  placeholder={t("inventory.retire.quantityLabel")}
                />
                <span class="text-xs opacity-60 mt-1">
                  {t("inventory.retire.quantityHint", {
                    available: availableToRetire,
                    quantity: item.quantity,
                  })}
                </span>
              </Field>
            )}
            <Field label={t("inventory.retire.reasonLabel")}>
              <input
                type="text"
                name="retiredReason"
                placeholder={t("inventory.retire.reasonLabel")}
                class="input w-full"
              />
            </Field>
            <div class="modal-action">
              <button
                type="button"
                class="btn"
                onclick="document.getElementById('retire-modal').close()"
              >
                {t("common.cancel")}
              </button>
              <button type="submit" class="btn btn-warning">
                {t("inventory.retire.button")}
              </button>
            </div>
          </form>
        </div>
        <form method="dialog" class="modal-backdrop">
          <button>{t("common.close")}</button>
        </form>
      </dialog>
    </>
  );
}

inventoryRoutes.get("/:id/edit", requireAuth("inventory:read"), async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const returnTo = returnToOf(c);
  if (!user.permissions.has("inventory:manage"))
    return c.redirect(withReturnTo(`/inventory/${id}`, returnTo));
  const item = await fetchItem(id);
  if (!item) return c.notFound();

  const assignmentList = assignmentDisplayList(item);
  const isBatch = item.quantity > 1;
  const lendingItem = await db.query.lendingItems.findFirst({
    where: eq(lendingItems.inventoryItemId, item.id),
  });

  const values: Partial<InventoryFieldValues> & { tagsList?: string[] } = {
    name: item.name,
    commissionedAt: item.commissionedAt ?? "",
    purchasePrice: item.purchasePrice ?? "",
    notes: item.notes ?? "",
    serialsList: sortedSerials(item),
    quantity: String(item.quantity),
    assignedMemberId: !isBatch ? (assignmentList[0]?.memberId ?? "") : "",
    tagsList: item.tags.map((tg) => tg.tag),
    numbersList: sortedNumbers(item),
    enabledFieldsList: (item.enabledFields ?? []) as InventoryField[],
    locationText: item.locationText ?? "",
    coordinates:
      item.latitude != null && item.longitude != null ? `${item.latitude}, ${item.longitude}` : "",
    latitude: item.latitude ?? "",
    longitude: item.longitude ?? "",
  };

  // Zurücknehmen ist nur ohne Vorgänge möglich (Cascade würde die Historie löschen).
  const hasLoans = lendingItem
    ? Boolean(
        await db.query.lendingLoans.findFirst({
          where: eq(lendingLoans.lendingItemId, lendingItem.id),
        }),
      )
    : false;

  return c.html(
    <Layout title={item.name} user={user}>
      {item.retiredAt && (
        <div class="alert alert-warning max-w-2xl mb-4">
          {t("inventory.retire.retiredNotice", { date: formatDate(item.retiredAt) })}
          {item.retiredReason ? ` — ${item.retiredReason}` : ""}
        </div>
      )}
      {!item.retiredAt && item.retiredQuantity > 0 && (
        <div class="alert alert-warning max-w-2xl mb-4">
          {t("inventory.retire.partialNotice", {
            retired: item.retiredQuantity,
            quantity: item.quantity,
          })}
          {item.retiredReason ? ` — ${item.retiredReason}` : ""}
        </div>
      )}
      <InventoryForm
        title={item.name}
        action={`/inventory/${item.id}`}
        formId="inventory-edit-form"
        returnTo={returnTo}
        cancelHref={withReturnTo(`/inventory/${item.id}`, returnTo)}
        values={await withFree({ ...values, fieldLocks: await fieldLocks(item) }, item.id)}
        assignedMemberName={!isBatch ? assignmentList[0]?.name : undefined}
        assignments={isBatch ? assignmentList : []}
        lendable={lendableField(user, Boolean(lendingItem), {
          editable: Boolean(lendingItem) || !item.retiredAt,
          locked: hasLoans,
          // s.o. in POST /:id: Einzel-Tracking folgt der Menge, solange kein Verleihvorgang existiert.
          individualTracking:
            lendingItem && hasLoans ? lendingItem.individualTracking : item.quantity <= 1,
          publicRequestable: lendingItem?.publicRequestable,
          publicDescription: lendingItem?.publicDescription,
          maxRequestQuantity: lendingItem?.maxRequestQuantity,
          timesRequired: lendingItem?.timesRequired,
          requestLink: lendingItem
            ? new URL(`/lend/${lendingItem.id}`, env.OIDC_APP_URL).toString()
            : undefined,
        })}
      />
    </Layout>,
  );
});

inventoryRoutes.post("/:id", requireAuth("inventory:manage"), async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const existing = await fetchItem(id);
  if (!existing) return c.notFound();

  const body = await c.req.parseBody({ all: true });
  const returnTo = returnToOf(c, body);
  const { values, errors } = parseInventoryFields(body);
  const tags = canonicalizeTags(parseTags(body, "tags"), await tagVocabulary());
  const numbers = hasField(values.enabledFieldsList, "numbers") ? parseList(body, "numbers") : [];
  const serials = hasField(values.enabledFieldsList, "serials") ? parseList(body, "serials") : [];
  const insertValues = toInsertValues(values);
  const { assignments, error: assignmentError } = resolveAssignments(
    values,
    insertValues.enabledFields,
    insertValues.quantity,
    existing.retiredQuantity,
  );
  if (assignmentError) errors.assignments = assignmentError;
  const numbersError = await validateNumbers(numbers, insertValues.quantity, id);
  if (numbersError) errors.numbers = numbersError;
  const serialsError = validateSerials(serials, insertValues.quantity);
  if (serialsError) errors.serials = serialsError;
  const { rows: inspectionRows, errors: inspectionErrors } = hasField(
    values.enabledFieldsList,
    "inspection",
  )
    ? parseInspectionRows(body, new Date().toISOString().slice(0, 10))
    : { rows: [] as InspectionFormRow[], errors: {} as Record<number, InspectionRowError> };
  if (Object.keys(inspectionErrors).length > 0)
    errors.inspections = t("inventory.form.inspectionsInvalid");
  // Nachweis: Prüfarten mit erfassten Prüfungen lassen sich nicht entfernen (FK restrict, hier vorab mit klarer Meldung).
  const removedIds = diffInspections(
    existing.inspections.map((r) => r.id),
    inspectionRows,
  ).deleteIds;
  if (removedIds.length > 0) {
    const used = await db
      .selectDistinct({ id: inventoryInspectionRecords.inspectionId })
      .from(inventoryInspectionRecords)
      .where(inArray(inventoryInspectionRecords.inspectionId, removedIds));
    const names = existing.inspections
      .filter((r) => used.some((u) => u.id === r.id))
      .map((r) => r.name);
    if (names.length > 0)
      errors.inspections = t("inventory.form.inspectionHasRecords", { name: names.join(", ") });
  }

  // Sperre: ein Feld lässt sich nur abwählen, solange es am gespeicherten Posten leer ist (nichts geht still verloren).
  const lockedFields = INVENTORY_FIELDS.filter(
    (f) => hasField(existing.enabledFields, f) && !hasField(insertValues.enabledFields, f),
  );
  const storedFree = await db.query.inventoryFieldValues.findMany({
    where: eq(inventoryFieldValues.inventoryItemId, id),
  });
  const free = await resolveFree(values, storedFree);
  if (free.error) errors.freeFields = free.error;
  if (lockedFields.length > 0) {
    const stored = await db.query.lendingItems.findFirst({
      where: eq(lendingItems.inventoryItemId, id),
    });
    const openLoan = stored
      ? await db.query.lendingLoans.findFirst({
          where: and(eq(lendingLoans.lendingItemId, stored.id), isNull(lendingLoans.returnedAt)),
        })
      : undefined;
    const state = {
      quantity: existing.quantity,
      retiredQuantity: existing.retiredQuantity,
      numbers: existing.numbers.length,
      serials: existing.serials.length,
      assignments: existing.assignments.length,
      locationText: existing.locationText,
      latitude: existing.latitude,
      longitude: existing.longitude,
      inspections: existing.inspections.length,
      activeLoans: openLoan ? 1 : 0,
    };
    const blocked = lockedFields.filter((f) => !isFieldEmpty(f, state));
    if (blocked.length > 0)
      values.enabledFieldsList = [...(values.enabledFieldsList ?? []), ...blocked];
    if (blocked.length > 0)
      errors.enabledFields = t("inventory.form.fieldLocked", {
        fields: blocked.map((f) => t(`inventory.field.${f}`)).join(", "),
      });
  }

  // Verleih-Flag: nur mit lending:manage, serverseitig geprüft (UI-Disabled ist nur Komfort).
  const wantsLendable = trimmed(body, "lendable") === "1";
  const canManageLending = user.permissions.has("lending:manage");
  const lendingItem = canManageLending
    ? await db.query.lendingItems.findFirst({ where: eq(lendingItems.inventoryItemId, id) })
    : undefined;
  const lendingHasLoans = lendingItem
    ? Boolean(
        await db.query.lendingLoans.findFirst({
          where: eq(lendingLoans.lendingItemId, lendingItem.id),
        }),
      )
    : false;
  let lendingChange: "enable" | "disable" | null = null;
  let lendableError: string | undefined;
  if (canManageLending) {
    if (wantsLendable && !lendingItem) {
      if (existing.retiredAt) lendableError = t("inventory.form.lendableRetired");
      else lendingChange = "enable";
    } else if (!wantsLendable && lendingItem) {
      if (lendingHasLoans) lendableError = t("inventory.form.lendableLocked");
      else lendingChange = "disable";
    }
  }
  if (lendableError) errors.lendable = lendableError;

  // Einzel-Tracking folgt der Menge, solange kein Verleihvorgang existiert — sonst würde eine
  // nachträgliche Mengenänderung die laufende Verleih-Historie inkonsistent machen (fix ab erstem Vorgang).
  const individualTracking =
    lendingItem && lendingHasLoans ? lendingItem.individualTracking : insertValues.quantity <= 1;
  const publicRequestable = canManageLending && trimmed(body, "publicRequestable") === "1";
  const publicDescription =
    canManageLending && wantsLendable ? sanitizeRichText(trimmed(body, "publicDescription")) : "";
  const publicDescriptionError =
    publicDescription.length > PUBLIC_DESCRIPTION_MAX_LENGTH
      ? t("lend.form.publicDescriptionTooLong")
      : undefined;
  const timesRequired = canManageLending && trimmed(body, "timesRequired") === "1";
  let maxRequestQuantity = 0;
  let maxRequestQuantityError: string | undefined;
  if (canManageLending && !individualTracking) {
    const limited = trimmed(body, "maxRequestLimited") === "1";
    if (limited) maxRequestQuantity = Number(trimmed(body, "maxRequestQuantity"));
    if (
      limited &&
      (!Number.isInteger(maxRequestQuantity) ||
        maxRequestQuantity < 1 ||
        maxRequestQuantity > insertValues.quantity)
    )
      maxRequestQuantityError = t("lending.loans.error.invalidQuantity");
  }

  if (Object.keys(errors).length > 0 || maxRequestQuantityError || publicDescriptionError) {
    const assignmentNames = await resolveAssignmentNames(assignments);
    return c.html(
      <Layout title={existing.name} user={user}>
        <InventoryForm
          title={existing.name}
          action={`/inventory/${id}`}
          formId="inventory-edit-form"
          returnTo={returnTo}
          cancelHref={withReturnTo(`/inventory/${id}`, returnTo)}
          values={
            await withFree(
              {
                ...values,
                tagsList: tags,
                numbersList: numbers,
                serialsList: serials,
                inspectionRows,
                inspectionErrors,
                fieldLocks: await fieldLocks(existing),
              },
              id,
            )
          }
          errors={errors}
          assignedMemberName={assignmentNames[0]?.name}
          assignments={assignmentNames}
          lendable={lendableField(user, wantsLendable, {
            error: lendableError,
            individualTracking,
            publicRequestable,
            publicDescription,
            maxRequestQuantity,
            timesRequired,
            errors: {
              maxRequestQuantity: maxRequestQuantityError,
              publicDescription: publicDescriptionError,
            },
          })}
        />
      </Layout>,
      422,
    );
  }

  try {
    await updateItem({
      id,
      values: insertValues,
      tags,
      numbers,
      serials,
      inspections: inspectionRows,
      free: free.rows,
      assignments,
      existingInspections: existing.inspections,
      lending: canManageLending
        ? {
            change: lendingChange,
            existingId: lendingItem?.id,
            publicRequestable,
            publicDescription: publicDescription || null,
            maxRequestQuantity,
            timesRequired,
          }
        : undefined,
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    if (isInspectionNameViolation(err))
      errors.inspections = t("inventory.form.inspectionError.duplicate");
    else errors.numbers = t("inventory.form.numberRace");
    const assignmentNames = await resolveAssignmentNames(assignments);
    return c.html(
      <Layout title={existing.name} user={user}>
        <InventoryForm
          canConfigure={user.permissions.has("inventory:configure")}
          title={existing.name}
          action={`/inventory/${id}`}
          formId="inventory-edit-form"
          returnTo={returnTo}
          cancelHref={withReturnTo(`/inventory/${id}`, returnTo)}
          values={
            await withFree(
              {
                ...values,
                tagsList: tags,
                numbersList: numbers,
                serialsList: serials,
                inspectionRows,
                inspectionErrors,
              },
              id,
            )
          }
          errors={errors}
          assignedMemberName={assignmentNames[0]?.name}
          assignments={assignmentNames}
          lendable={lendableField(user, wantsLendable, { error: lendableError })}
        />
      </Layout>,
      422,
    );
  }

  setFlash(c, t("inventory.flash.saved"), "success");
  return c.redirect(withReturnTo(`/inventory/${id}`, returnTo));
});

// POST /inventory/:id/retire — soft-delete; for a batch, retires `retireQuantity`
// more pieces (default: everything not yet assigned/retired). The item is fully
// archived (retiredAt set, same as before) once retiredQuantity reaches quantity.
inventoryRoutes.post("/:id/retire", requireAuth("inventory:manage"), async (c) => {
  const id = c.req.param("id");
  const item = await fetchItem(id);
  if (!item) return c.notFound();

  const body = await c.req.parseBody();
  const reason = trimmed(body, "retiredReason");
  const assignedTotal = item.assignments.reduce((sum, a) => sum + a.quantity, 0);
  const available = item.quantity - item.retiredQuantity - assignedTotal;
  const requested =
    item.quantity > 1 ? Math.max(1, Math.round(Number(trimmed(body, "retireQuantity"))) || 1) : 1;
  const retireQuantity = Math.min(Math.max(requested, 1), Math.max(available, 1));
  const retiredQuantity = Math.min(item.quantity, item.retiredQuantity + retireQuantity);

  await db
    .update(inventoryItems)
    .set({
      retiredQuantity,
      retiredAt: retiredQuantity >= item.quantity ? new Date().toISOString().slice(0, 10) : null,
      retiredReason: reason || null,
    })
    .where(eq(inventoryItems.id, id));
  setFlash(c, t("inventory.flash.retired"), "success");
  return c.redirect(withReturnTo(`/inventory/${id}`, returnToOf(c)));
});

// POST /inventory/:id/reactivate — undo the retirement entirely, low effort, keeps
// the soft-delete character of this feature consistent.
inventoryRoutes.post("/:id/reactivate", requireAuth("inventory:manage"), async (c) => {
  const id = c.req.param("id");
  await db
    .update(inventoryItems)
    .set({ retiredAt: null, retiredReason: null, retiredQuantity: 0 })
    .where(eq(inventoryItems.id, id));
  setFlash(c, t("inventory.flash.reactivated"), "success");
  return c.redirect(withReturnTo(`/inventory/${id}`, returnToOf(c)));
});

// GET /inventory/inspections — Prüfungen-Liste (Fristen + Historie), filter-UX identisch zu /anniversaries.
// Karte: aktive Posten mit Koordinaten, Tag-Filter wie die Liste. Vor "/:id" registrieren.
inventoryRoutes.get("/map", requireAuth("inventory:read"), async (c) => {
  const user = c.get("user")!;
  const tagFilter = c.req.queries("tag") ?? [];
  const dueFilter = parseMulti(c.req.queries("due"), ["overdue", "soon", "ok", "none"]);
  const today = new Date().toISOString().slice(0, 10);
  const all = await fetchItems();
  const { located: allLocated, missing } = splitByCoordinates(all, tagFilter);
  const allTags = [...new Set(all.flatMap((i) => i.tags.map((x) => x.tag)))].sort((a, b) =>
    a.localeCompare(b, "de"),
  );

  const markers = allLocated.flatMap((item) => {
    const open = item.inspections
      .filter((r) => r.dueDate)
      .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
    const status: DueStatus = earliestDueStatus(
      open.map((r) => r.dueDate),
      today,
    );
    if (dueFilter.length && !dueFilter.includes(status)) return [];
    const tagNames = item.tags.map((x) => x.tag);
    const styleTag = tagNames.find((x) => TAG_STYLES[x.toLowerCase()]);
    const icon = (
      <Icon name={styleTag ? TAG_STYLES[styleTag.toLowerCase()].icon : "icon-[tabler--map-pin]"} />
    );
    const numbers = item.numbers.map((n) => n.number);
    const tone = {
      none: "badge-ghost",
      ok: "badge-success",
      soon: "badge-warning",
      overdue: "badge-error",
    }[status];
    const popup = (
      <div class="space-y-1">
        <div class="flex items-start justify-between gap-x-2 gap-y-2 flex-wrap">
          <a href={`/inventory/${item.id}`} data-return class="link font-semibold">
            {item.name}
          </a>
          {open.length > 0 && (
            <span
              class={`badge badge-sm ${tone}`}
            >{`${open[0].name} · ${dueText(open[0].dueDate, today)}`}</span>
          )}
        </div>
        {tagNames.length > 0 && (
          <div class="flex flex-wrap gap-1">
            <TagBadges tags={tagNames} />
          </div>
        )}
        {numbers.length > 0 && (
          <div class="text-sm">
            {numbers[0]}
            {numbers.length > 1 ? ` +${numbers.length - 1}` : ""}
          </div>
        )}
        {item.locationText && <div class="text-sm">{item.locationText}</div>}
        {open.length > 1 && (
          <div class="text-xs">
            {t("inventory.map.moreInspections", { count: open.length - 1 })}
          </div>
        )}
      </div>
    );
    return [
      {
        id: item.id,
        name: item.name,
        lat: Number(item.latitude),
        lng: Number(item.longitude),
        status,
        icon: icon.toString(),
        popup: popup.toString(),
      },
    ];
  });
  const legend: [DueStatus, string][] = [
    ["none", "badge-ghost"],
    ["ok", "badge-success"],
    ["soon", "badge-warning"],
    ["overdue", "badge-error"],
  ];

  return c.html(
    <Layout title={t("inventory.map.title")} user={user}>
      <PageHeader
        title={t("inventory.map.title")}
        actions={
          <HeaderAction
            icon="icon-[tabler--clipboard-list]"
            label={t("inventory.map.toList")}
            href={buildListUrl("/inventory", { tag: tagFilter })}
          />
        }
      />
      <FilterDialog
        navbar
        id="inventory-map-filter-dialog"
        labels={navFilterLabels()}
        hidden={[]}
        sections={[
          {
            type: "chips",
            param: "due",
            title: t("inventory.filter.due"),
            selected: dueFilter,
            options: [
              { value: "overdue", label: t("inventory.map.legend.overdue"), tone: "btn-error" },
              { value: "soon", label: t("inventory.map.legend.soon"), tone: "btn-warning" },
              { value: "ok", label: t("inventory.map.legend.ok"), tone: "btn-success" },
              { value: "none", label: t("inventory.map.legend.none"), tone: "btn-neutral" },
            ],
          },
          {
            type: "list",
            compact: true,
            param: "tag",
            title: t("inventory.table.tags"),
            options: allTags.map((tag) => ({ value: tag, label: tag })),
            selected: tagFilter,
          },
        ]}
      />
      <div class="flex flex-wrap items-center gap-3 mb-4">
        <div
          class="flex flex-wrap items-center gap-2 text-sm"
          aria-label={t("inventory.map.legend")}
        >
          {legend.map(([s, cls]) => (
            <span class={`badge ${cls}`}>{t(`inventory.map.legend.${s}`)}</span>
          ))}
        </div>
        {missing > 0 && (
          <a
            href={buildListUrl("/inventory", { tag: tagFilter, nocoords: "1" })}
            class="link text-sm"
          >
            {t(`inventory.map.noCoords.${missing === 1 ? "one" : "other"}`, { count: missing })}
          </a>
        )}
      </div>
      <link rel="stylesheet" href="/css/leaflet.css" />
      <div
        id="inventory-map"
        role="region"
        aria-label={t("inventory.map.aria")}
        data-markers={JSON.stringify(markers)}
        data-reset-label={t("map.resetView")}
        data-attribution={t("inventory.map.attribution")}
        class="flex-1 min-h-[24rem] rounded-box border border-base-300 z-0"
      />
      <script src="/js/inventory-map.min.js"></script>
    </Layout>,
  );
});

inventoryRoutes.get("/inspections", requireAuth("inventory:read"), async (c) => {
  const user = c.get("user")!;
  const canConfigure = user.permissions.has("inventory:configure");
  if (canConfigure && c.req.query("view") === "templates") return renderTemplateList(c);
  const today = new Date().toISOString().slice(0, 10);

  const range = parseRange(c.req.query(), today, "future", {
    start: addMonths(today, -12),
    end: addMonths(today, 12),
  });
  const baseRange = parseRange({}, today, "future", {
    start: addMonths(today, -12),
    end: addMonths(today, 12),
  });
  const { start, end } = range;
  const inspectionFilter = c.req.queries("inspection") ?? [];

  const all = await fetchItems();
  const inspectionNames = distinctInspectionNames(all.flatMap((item) => item.inspections));
  // Überfällige Prüfarten immer anzeigen, unabhängig vom Zeitraum-Filter — sonst
  // verschwinden sie aus der Liste, sobald "start" nicht mehr in der Vergangenheit liegt.
  const overdueItems = generateInspectionDueItems(all, "0000-01-01", today, inspectionFilter);
  const dueInRange = generateInspectionDueItems(all, start, end, inspectionFilter);
  const seen = new Set(overdueItems.map((d) => d.inspectionId));
  const due = [...overdueItems, ...dueInRange.filter((d) => !seen.has(d.inspectionId))].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.name.localeCompare(b.name, "de") ||
      a.inspectionName.localeCompare(b.inspectionName, "de"),
  );

  const status = ["upcoming", "done"].includes(c.req.query("status") ?? "")
    ? c.req.query("status")!
    : "all";
  const qs = (extra: Record<string, string | undefined>) =>
    buildListUrl(
      "/inventory/inspections",
      {
        ...rangeParams(range),
        inspection: inspectionFilter,
        status: status === "all" ? undefined : status,
      },
      extra,
    );
  const presets = rangePresets(today, "future");

  // Zwei Abfragen, eine Zeilenform: Fristen (überfällig, dann aufsteigend) vor Historie (absteigend).
  const dueRows =
    status === "done"
      ? []
      : due.map((d) => ({
          key: d.inspectionId,
          date: d.dueDate,
          itemId: d.id,
          itemName: d.name,
          inspectionName: d.inspectionName,
          overdue: d.dueDate < today,
          record: undefined as undefined | InspectionRecordRow,
        }));
  const records =
    status === "upcoming"
      ? []
      : ((await db.query.inventoryInspectionRecords.findMany({
          where: and(
            gte(inventoryInspectionRecords.inspectedAt, start),
            lte(inventoryInspectionRecords.inspectedAt, end),
          ),
          with: { inspection: { with: { item: true } }, inspector: true, recorder: true },
        })) as (InspectionRecordRow & {
          inspection: { name: string; item: { id: string; name: string } };
        })[]);
  const doneRows = records
    .filter((r) => inspectionFilter.length === 0 || inspectionFilter.includes(r.inspection.name))
    .sort((x, y) => y.inspectedAt.localeCompare(x.inspectedAt) || +y.createdAt - +x.createdAt)
    .map((r) => ({
      key: r.id,
      date: r.inspectedAt,
      itemId: r.inspection.item.id,
      itemName: r.inspection.item.name,
      inspectionName: r.inspection.name,
      overdue: false,
      record: r,
    }));
  const rows = [...dueRows, ...doneRows];

  return c.html(
    <Layout title={t("inventory.inspections.title")} user={user}>
      <PageHeader title={inspectionTitle("inspections", canConfigure)} />

      <FilterDialog
        navbar
        id="inspections-filter-dialog"
        labels={navFilterLabels()}
        hidden={[]}
        sections={[
          {
            type: "custom",
            param: "range",
            title: t("filter.quick.label"),
            selected: range.mode === "default" ? [] : ["1"],
            node: (
              <QuickRangeFilter
                presets={presets}
                range={range}
                base={baseRange}
                dir="future"
                action="/inventory/inspections"
                bare
                href={(p) => qs(p)}
              />
            ),
          },
          {
            type: "list",
            compact: true,
            param: "inspection",
            title: t("inventory.filter.inspection"),
            options: inspectionNames.map((n) => ({ value: n, label: n })),
            selected: inspectionFilter,
          },
          {
            type: "select",
            param: "status",
            title: t("inventory.inspections.table.status"),
            allLabel: t("inventory.inspections.status.all"),
            selected: status === "all" ? [] : [status],
            options: (["upcoming", "done"] as const).map((v) => ({
              value: v,
              label: t(`inventory.inspections.status.${v}`),
            })),
          },
        ]}
      />

      {rows.length === 0 ? (
        <p class="text-center opacity-50 py-8">{t("inventory.inspections.empty")}</p>
      ) : (
        <div class="overflow-x-auto">
          <table class="table table-zebra table-cards w-full">
            <thead>
              <tr>
                <th>{t("inventory.inspections.table.date")}</th>
                <th>{t("inventory.inspections.table.item")}</th>
                <th>{t("inventory.inspections.table.inspection")}</th>
                <th>{t("inventory.inspections.table.status")}</th>
                <th>{t("inventory.inspection.result")}</th>
                <th>{t("inventory.inspection.inspector")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colspan={6} class="text-center opacity-50 py-8">
                    {t("inventory.inspections.empty")}
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.key}>
                  <td
                    data-label={t("inventory.inspections.table.date")}
                    class={r.overdue ? "text-error font-semibold" : ""}
                  >
                    {r.record ? (
                      <a
                        class="link"
                        data-return
                        href={`/inventory/${r.itemId}/inspections/${r.record.id}`}
                      >
                        {formatDate(r.date)}
                      </a>
                    ) : (
                      formatDate(r.date)
                    )}
                  </td>
                  <td data-label={t("inventory.inspections.table.item")}>
                    <a class="link" data-return href={`/inventory/${r.itemId}`}>
                      {r.itemName}
                    </a>
                  </td>
                  <td data-label={t("inventory.inspections.table.inspection")}>
                    {r.inspectionName}
                  </td>
                  <td data-label={t("inventory.inspections.table.status")}>
                    {r.record ? (
                      t("inventory.inspections.status.done")
                    ) : r.overdue ? (
                      <span class="badge badge-error badge-sm">
                        {t("inventory.inspections.overdue")}
                      </span>
                    ) : (
                      t("inventory.inspections.status.upcoming")
                    )}
                  </td>
                  <td data-label={t("inventory.inspection.result")}>
                    {r.record ? (
                      <ResultDot result={r.record.result} legacy={isLegacyRecord(r.record)} />
                    ) : null}
                  </td>
                  <td data-label={t("inventory.inspection.inspector")}>
                    {r.record?.inspector ? personName(r.record.inspector) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Layout>,
  );
});

// GET /inventory/search-members — debounced live search for the PSA assignment
// picker and (scope=all) the Verleih-Ausleiher-Picker. Own route (not /members'
// search) so the aktiv/jugend filter is enforced by the query itself. Status is
// derived app-side (not stored), so every candidate's assignments are loaded to
// compute it — same approach as anniversaries.tsx.
// scope=active (default, PSA-Picker): nur aktiv/jugend. scope=all (Verleih-
// Picker): ungefiltert — auch Passive/Ehemalige können etwas ausleihen.
inventoryRoutes.get(
  "/search-members",
  requireAuth(["inventory:manage", "lending:manage"]),
  async (c) => {
    const q = (c.req.query("q") ?? "").trim();
    if (q.length < 2) return c.html("");
    const scope = c.req.query("scope") === "all" ? "all" : "active";

    // Status is derived app-side (not stored), so every candidate's assignments are
    // loaded to compute it — same approach as anniversaries.tsx. Member counts stay
    // small enough that this full scan is fine.
    const all = await loadMembersWithRelations();
    const matches = all.filter((m: any) =>
      `${m.person.firstName} ${m.person.lastName}`.toLowerCase().includes(q.toLowerCase()),
    );

    const results = matches
      .map((m: any) => ({
        id: m.id,
        firstName: m.person.firstName,
        lastName: m.person.lastName,
        status: memberStatus(m, m.person.birthDate, m.assignments),
      }))
      .filter((m) => scope === "all" || ASSIGNABLE_MEMBER_STATUSES.has(m.status))
      .sort((a, b) => a.lastName.localeCompare(b.lastName, "de"))
      .slice(0, 10);

    return c.html(
      <PickerOptions
        empty={t("inventory.form.assignedMemberNoResults")}
        options={results.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}` }))}
      />,
    );
  },
);

type InspectionRecordRow = typeof inventoryInspectionRecords.$inferSelect & {
  inspection: { name: string };
  inspector: { firstName: string; lastName: string } | null;
  recorder: { name: string } | null;
};

// Aus der Migration übernommene Zeilen (ohne Ergebnis/Urheber) sind nicht änderbar.
const isLegacyRecord = (r: { result: unknown; recordedBy: unknown; inspectorPersonId: unknown }) =>
  r.result == null && r.recordedBy == null && r.inspectorPersonId == null;

const personName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

const INSPECTION_DIALOG_SCRIPT = `
  function filterHistory(sel) {
    document.querySelectorAll('[data-history-row]').forEach(function(r) { r.hidden = sel.value !== '' && r.dataset.historyRow !== sel.value; });
  }
`;

function ResultDot({ result, legacy }: { result: "passed" | "failed" | null; legacy: boolean }) {
  const cls =
    result === "passed"
      ? "status-success"
      : result === "failed"
        ? "status-error"
        : "status-neutral";
  const label = t(`inventory.inspection.result.${result ?? "unknown"}`);
  return (
    <>
      <span class="inline-flex items-center gap-2">
        <span class={`status ${cls}`} aria-hidden="true" />
        {label}
      </span>
      {legacy && <div class="opacity-60 text-xs">{t("inventory.inspection.legacy")}</div>}
    </>
  );
}

function InvSection({
  icon,
  title,
  children,
}: {
  icon: `icon-[tabler--${string}]`;
  title: string;
  children: unknown;
}) {
  return (
    <section class="card bg-base-100 border border-base-300 break-inside-avoid mb-6">
      <div class="card-body gap-4">
        <h2 class="text-lg font-semibold flex items-center gap-2">
          <Icon name={icon} class="h-5 w-5 opacity-60" />
          {title}
        </h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">{children as never}</div>
      </div>
    </section>
  );
}

function InspectionList({
  item,
  records,
  canInspect,
  today,
}: {
  item: ItemWithRelations;
  records: InspectionRecordRow[];
  canInspect: boolean;
  today: string;
}) {
  const rows = item.inspections
    .slice()
    .sort(
      (a, b) =>
        (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
        a.name.localeCompare(b.name, "de"),
    );
  const history = records
    .slice()
    .sort((a, b) => b.inspectedAt.localeCompare(a.inspectedAt) || +b.createdAt - +a.createdAt);
  return (
    <div class="mt-6 max-w-5xl">
      <h2 class="text-lg font-semibold flex items-center gap-2 mb-2">
        <Icon name="icon-[tabler--calendar-check]" class="h-5 w-5 opacity-60" />
        {t("inventory.field.inspection")}
      </h2>
      <table class="table table-cards w-full">
        <thead>
          <tr>
            <th>{t("inventory.form.inspectionName")}</th>
            <th>{t("inventory.form.inspectionLast")}</th>
            <th>{t("inventory.form.inspectionDue")}</th>
            {canInspect && <th></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const overdue = r.dueDate != null && r.dueDate < today;
            const next = nextDueDate(r.dueDate, r.intervalMonths, today) ?? "";
            const dialogId = `inspection-done-${r.id}`;
            return (
              <tr>
                <td class="font-semibold">
                  {r.name}
                  {r.intervalMonths ? (
                    <span class="opacity-60 text-sm">
                      {" "}
                      · {t("inventory.inspection.everyMonths", { count: r.intervalMonths })}
                    </span>
                  ) : null}
                </td>
                <td data-label={t("inventory.form.inspectionLast")}>
                  {r.inspectedAt ? formatDate(r.inspectedAt) : "—"}
                </td>
                <td
                  data-label={t("inventory.form.inspectionDue")}
                  class={overdue ? "text-error font-semibold" : ""}
                >
                  {r.dueDate ? formatDate(r.dueDate) : "—"}
                  {overdue && (
                    <span class="badge badge-error badge-sm ml-1">
                      {t("inventory.inspections.overdue")}
                    </span>
                  )}
                </td>
                {canInspect && (
                  <td class="text-right">
                    <button
                      type="button"
                      class="btn btn-sm btn-outline btn-primary"
                      aria-label={t("inventory.inspection.markDone")}
                      title={t("inventory.inspection.markDone")}
                      onclick={`document.getElementById('${dialogId}').showModal()`}
                    >
                      <Icon name="icon-[tabler--checkup-list]" class="h-4 w-4" />
                      <span class="hidden md:inline">{t("inventory.inspection.markDone")}</span>
                    </button>
                    <dialog id={dialogId} class="modal text-left">
                      <div class="modal-box">
                        <h3 class="font-bold text-lg">
                          {t("inventory.inspection.doneTitle", { name: r.name })}
                        </h3>
                        <form
                          method="post"
                          action={`/inventory/${item.id}/inspections/${r.id}/done`}
                          class="space-y-2 mt-2"
                          onchange="var d=this.elements.dueDate;if(d)d.disabled=this.elements.result.value==='failed'"
                          onsubmit={`var d=this.elements.dueDate;return !d||d.disabled||!d.value||d.value>=this.elements.inspectedAt.value||confirm(${JSON.stringify(t("inventory.inspection.dueBeforeDoneConfirm"))})`}
                        >
                          <Field label={t("inventory.inspection.doneDate")}>
                            <input
                              type="date"
                              name="inspectedAt"
                              value={today}
                              max={today}
                              required
                              class="input w-full"
                            />
                          </Field>
                          <Field label={t("inventory.inspection.result")}>
                            <div class="flex gap-4">
                              <label class="label cursor-pointer gap-2">
                                <input
                                  type="radio"
                                  name="result"
                                  value="passed"
                                  class="radio radio-sm"
                                  checked
                                />
                                {t("inventory.inspection.result.passed")}
                              </label>
                              <label class="label cursor-pointer gap-2">
                                <input
                                  type="radio"
                                  name="result"
                                  value="failed"
                                  class="radio radio-sm"
                                />
                                {t("inventory.inspection.result.failed")}
                              </label>
                            </div>
                          </Field>
                          <Field label={t("inventory.inspection.inspector")} floating={false}>
                            <EntityPicker
                              name="inspectorPersonId"
                              searchUrl="/inventory/search-persons"
                              placeholder={t("inventory.inspection.inspectorSearch")}
                            />
                          </Field>
                          {r.intervalMonths && (
                            <Field
                              label={t("inventory.form.inspectionDue")}
                              hint={`${t("inventory.inspection.dueHint")} ${t("inventory.inspection.dueFailedHint")}`}
                            >
                              <input type="date" name="dueDate" value={next} class="input w-full" />
                            </Field>
                          )}
                          <Field label={t("inventory.inspection.note")}>
                            <textarea
                              name="note"
                              class="textarea w-full"
                              rows={2}
                              maxlength={1000}
                            />
                          </Field>
                          <div class="modal-action">
                            <button
                              type="button"
                              class="btn"
                              onclick={`document.getElementById('${dialogId}').close()`}
                            >
                              {t("common.cancel")}
                            </button>
                            <button type="submit" class="btn btn-primary">
                              {t("inventory.inspection.markDone")}
                            </button>
                          </div>
                        </form>
                      </div>
                      <form method="dialog" class="modal-backdrop">
                        <button>{t("common.close")}</button>
                      </form>
                    </dialog>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div class="mt-8 flex items-center justify-between">
        <div class="text-sm opacity-60">{t("inventory.inspection.history")}</div>
        <label class="select select-sm w-auto">
          <select aria-label={t("inventory.inspection.history")} onchange="filterHistory(this)">
            <option value="">{t("inventory.inspection.historyAll")}</option>
            {rows.map((r) => (
              <option value={r.id}>{r.name}</option>
            ))}
          </select>
        </label>
      </div>
      <table class="table table-cards w-full">
        <thead>
          <tr>
            <th>{t("inventory.inspection.doneDate")}</th>
            <th>{t("inventory.form.inspectionName")}</th>
            <th>{t("inventory.inspection.result")}</th>
            <th>{t("inventory.inspection.inspector")}</th>
            <th>{t("inventory.inspection.note")}</th>
            <th>{t("inventory.inspection.recordedBy")}</th>
          </tr>
        </thead>
        <tbody>
          {history.length === 0 && (
            <tr>
              <td colspan={6} class="text-center opacity-50 py-4">
                {t("inventory.inspection.historyEmpty")}
              </td>
            </tr>
          )}
          {history.map((h) => (
            <tr data-history-row={h.inspectionId}>
              <td data-label={t("inventory.inspection.doneDate")}>
                <a class="link" data-return href={`/inventory/${item.id}/inspections/${h.id}`}>
                  {formatDate(h.inspectedAt)}
                </a>
              </td>
              <td data-label={t("inventory.form.inspectionName")}>{h.inspection.name}</td>
              <td data-label={t("inventory.inspection.result")}>
                <ResultDot result={h.result} legacy={isLegacyRecord(h)} />
              </td>
              <td
                data-label={t("inventory.inspection.inspector")}
                {...(h.inspector ? {} : { "data-empty": "" })}
              >
                {h.inspector ? personName(h.inspector) : "—"}
              </td>
              <td
                data-label={t("inventory.inspection.note")}
                class="whitespace-pre-line"
                {...(h.note ? {} : { "data-empty": "" })}
              >
                {h.note ?? "—"}
              </td>
              <td data-label={t("inventory.inspection.recordedBy")}>{h.recorder?.name ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <script dangerouslySetInnerHTML={{ __html: INSPECTION_DIALOG_SCRIPT }} />
    </div>
  );
}

// GET /inventory/search-persons — Personen-Picker für den Prüfer (nur Name, keine weiteren Daten).
inventoryRoutes.get("/search-persons", requireAuth("inventory:inspect"), async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  if (q.length < 2) return c.html("");
  const needle = `%${q}%`;
  const results = await db
    .select({ id: persons.id, firstName: persons.firstName, lastName: persons.lastName })
    .from(persons)
    .where(or(ilike(persons.firstName, needle), ilike(persons.lastName, needle)))
    .orderBy(asc(persons.lastName), asc(persons.firstName))
    .limit(10);
  return c.html(
    <PickerOptions
      empty={t("inventory.inspection.inspectorNone")}
      options={results.map((p) => ({ id: p.id, name: personName(p) }))}
    />,
  );
});

// POST /inventory/:id/inspections/:inspectionId/done — Prüfung erfassen: Verlaufszeile + Cache (inspectedAt/dueDate) in einer Transaktion.
inventoryRoutes.post(
  "/:id/inspections/:inspectionId/done",
  requireAuth("inventory:inspect"),
  async (c) => {
    const user = c.get("user")!;
    const id = c.req.param("id");
    const inspection = await db.query.inventoryInspections.findFirst({
      where: and(
        eq(inventoryInspections.id, c.req.param("inspectionId")),
        eq(inventoryInspections.inventoryItemId, id),
      ),
    });
    if (!inspection) return c.notFound();
    // Ausgemusterte Posten werden nicht mehr geprüft (der Button ist dort ausgeblendet, hier die serverseitige Sperre).
    const item = await db.query.inventoryItems.findFirst({
      where: eq(inventoryItems.id, id),
      columns: { retiredAt: true },
    });
    if (item?.retiredAt) {
      setFlash(c, t("inventory.inspection.retiredItem"), "error");
      return c.redirect(`/inventory/${id}`);
    }
    const body = await c.req.parseBody();
    const today = new Date().toISOString().slice(0, 10);
    const inspectedAt = trimmed(body, "inspectedAt");
    const override = trimmed(body, "dueDate");
    const resultRaw = trimmed(body, "result");
    const inspectorPersonId = trimmed(body, "inspectorPersonId") || null;
    const note = trimmed(body, "note").slice(0, 1000) || null;
    const result = resultRaw === "failed" ? "failed" : "passed";
    if (!isIsoDate(inspectedAt) || inspectedAt > today || (override && !isIsoDate(override))) {
      setFlash(c, t("inventory.inspection.invalidDone"), "error");
      return c.redirect(`/inventory/${id}`);
    }
    if (
      inspectorPersonId &&
      !(await db.query.persons.findFirst({
        where: eq(persons.id, inspectorPersonId),
        columns: { id: true },
      }))
    ) {
      setFlash(c, t("inventory.inspection.invalidDone"), "error");
      return c.redirect(`/inventory/${id}`);
    }
    const latest = await latestInspectionDate(inspection.id);
    // Nachtrag (älter als die jüngste Zeile): nur die Zeile anlegen, der Cache bleibt.
    const backfill = latest != null && inspectedAt < latest;
    const dueDate =
      result === "failed"
        ? inspection.dueDate
        : inspection.intervalMonths
          ? override || nextDueDate(inspection.dueDate, inspection.intervalMonths, inspectedAt)
          : null;
    await recordInspection({
      inspectionId: inspection.id,
      inspectedAt,
      result,
      inspectorPersonId,
      note,
      recordedBy: user.id,
      cache: backfill ? undefined : { dueDate },
    });
    setFlash(c, t("inventory.inspection.doneFlash"), "success");
    return c.redirect(`/inventory/${id}`);
  },
);

async function fetchInspectionRecord(itemId: string, recordId: string) {
  const record = (await db.query.inventoryInspectionRecords.findFirst({
    where: eq(inventoryInspectionRecords.id, recordId),
    with: { inspection: true, inspector: true, recorder: true },
  })) as
    | (InspectionRecordRow & { inspection: { name: string; inventoryItemId: string } })
    | undefined;
  return record && record.inspection.inventoryItemId === itemId ? record : undefined;
}

// GET /inventory/:id/inspections/:recordId — Detailseite einer Prüfung.
inventoryRoutes.get("/:id/inspections/:recordId", requireAuth("inventory:read"), async (c) => {
  const user = c.get("user")!;
  const id = c.req.param("id");
  const returnTo = returnToOf(c);
  const r = await fetchInspectionRecord(id, c.req.param("recordId"));
  if (!r) return c.notFound();
  const item = await db.query.inventoryItems.findFirst({
    where: eq(inventoryItems.id, id),
    columns: { name: true },
  });
  const legacy = isLegacyRecord(r);
  const base = `/inventory/${id}/inspections/${r.id}`;
  const remove = !legacy && user.permissions.has("inventory:inspection:delete") && (
    <DeleteDialog
      header
      id={`inspection-record-${r.id}`}
      action={withReturnTo(`${base}/delete`, returnTo)}
      title={t("inventory.inspection.deleteTitle")}
      body={t("inventory.inspection.deleteConfirm")}
    />
  );
  const title = `${r.inspection.name} · ${formatDate(r.inspectedAt)}`;
  return c.html(
    <Layout title={title} user={user}>
      <PageHeader
        title={title}
        backHref={`/inventory/${id}`}
        returnTo={returnTo}
        actions={
          <DetailActions
            editHref={
              !legacy && user.permissions.has("inventory:inspect")
                ? withReturnTo(`${base}/edit`, returnTo)
                : undefined
            }
            remove={remove}
          />
        }
      />
      <ViewGrid>
        <ViewField label={t("inventory.inspections.table.item")} value={item?.name} />
        <ViewField label={t("inventory.form.inspectionName")} value={r.inspection.name} />
        <ViewField label={t("inventory.inspection.doneDate")} value={formatDate(r.inspectedAt)} />
        <ViewField
          label={t("inventory.inspection.result")}
          value={<ResultDot result={r.result} legacy={legacy} />}
        />
        <ViewField
          label={t("inventory.inspection.inspector")}
          value={r.inspector ? personName(r.inspector) : null}
        />
        <ViewField label={t("inventory.inspection.recordedBy")} value={r.recorder?.name} />
        <ViewField
          label={t("inventory.inspection.note")}
          value={r.note && <span class="whitespace-pre-line">{r.note}</span>}
        />
      </ViewGrid>
    </Layout>,
  );
});

// GET /inventory/:id/inspections/:recordId/edit — nur Prüfer und Bemerkung (Datum/Ergebnis bleiben fest).
inventoryRoutes.get(
  "/:id/inspections/:recordId/edit",
  requireAuth("inventory:inspect"),
  async (c) => {
    const id = c.req.param("id");
    const returnTo = returnToOf(c);
    const r = await fetchInspectionRecord(id, c.req.param("recordId"));
    if (!r || isLegacyRecord(r)) return c.notFound();
    const base = `/inventory/${id}/inspections/${r.id}`;
    const title = t("inventory.inspection.editTitle", { name: r.inspection.name });
    return c.html(
      <Layout title={title} user={c.get("user")!}>
        <PageHeader
          title={title}
          backHref={`/inventory/${id}`}
          returnTo={returnTo}
          actions={
            <FormActions
              formId="inspection-record-form"
              cancelHref={withReturnTo(base, returnTo)}
            />
          }
        />
        <form
          id="inspection-record-form"
          method="post"
          action={withReturnTo(base, returnTo)}
          class="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl"
        >
          <ViewField label={t("inventory.inspection.doneDate")} value={formatDate(r.inspectedAt)} />
          <ViewField
            label={t("inventory.inspection.result")}
            value={<ResultDot result={r.result} legacy={false} />}
          />
          <Field label={t("inventory.inspection.inspector")} floating={false}>
            <EntityPicker
              name="inspectorPersonId"
              searchUrl="/inventory/search-persons"
              selectedId={r.inspectorPersonId ?? undefined}
              selectedName={r.inspector ? personName(r.inspector) : undefined}
              placeholder={t("inventory.inspection.inspectorSearch")}
            />
          </Field>
          <Field label={t("inventory.inspection.note")}>
            <textarea name="note" class="textarea w-full" rows={3} maxlength={1000}>
              {r.note ?? ""}
            </textarea>
          </Field>
        </form>
        <script dangerouslySetInnerHTML={{ __html: INSPECTION_DIALOG_SCRIPT }} />
      </Layout>,
    );
  },
);

// POST /inventory/:id/inspections/:recordId — Prüfer und Bemerkung speichern.
inventoryRoutes.post("/:id/inspections/:recordId", requireAuth("inventory:inspect"), async (c) => {
  const id = c.req.param("id");
  const returnTo = returnToOf(c);
  const r = await fetchInspectionRecord(id, c.req.param("recordId"));
  if (!r || isLegacyRecord(r)) return c.notFound();
  const body = await c.req.parseBody();
  const inspectorPersonId = trimmed(body, "inspectorPersonId") || null;
  if (
    inspectorPersonId &&
    !(await db.query.persons.findFirst({
      where: eq(persons.id, inspectorPersonId),
      columns: { id: true },
    }))
  ) {
    setFlash(c, t("inventory.inspection.invalidInspector"), "error");
    return c.redirect(withReturnTo(`/inventory/${id}/inspections/${r.id}/edit`, returnTo));
  }
  await db
    .update(inventoryInspectionRecords)
    .set({ inspectorPersonId, note: trimmed(body, "note").slice(0, 1000) || null })
    .where(eq(inventoryInspectionRecords.id, r.id));
  setFlash(c, t("inventory.inspection.editFlash"), "success");
  return c.redirect(withReturnTo(`/inventory/${id}/inspections/${r.id}`, returnTo));
});

// POST /inventory/:id/inspections/:recordId/delete — löscht die Zeile, inspectedAt der Prüfart wird neu berechnet (dueDate bleibt).
inventoryRoutes.post(
  "/:id/inspections/:recordId/delete",
  requireAuth("inventory:inspection:delete"),
  async (c) => {
    const id = c.req.param("id");
    const returnTo = returnToOf(c);
    const r = await fetchInspectionRecord(id, c.req.param("recordId"));
    if (!r || isLegacyRecord(r)) return c.notFound();
    await deleteInspectionRecord(r.id, r.inspectionId);
    setFlash(c, t("inventory.inspection.deleteFlash"), "success");
    return c.redirect(returnTo ?? `/inventory/${id}`);
  },
);

const BadgeList = ({ label, values }: { label: string; values: string[] }) =>
  values.length === 0 ? null : (
    <div>
      <div class="text-sm opacity-60">{label}</div>
      <div class="flex flex-wrap gap-1 mt-1">
        {values.map((n) => (
          <span class="badge badge-outline font-mono">{n}</span>
        ))}
      </div>
    </div>
  );

function InspectionBadge({ item, today }: { item: ItemWithRelations; today: string }) {
  const dates = item.inspections.map((r) => r.dueDate);
  const due = earliestDueStatus(dates, today);
  if (!hasField(item.enabledFields, "inspection") || due === "none" || item.retiredAt) return null;
  const next = dates.filter((d): d is string => !!d).sort()[0];
  const tone = { ok: "badge-success", soon: "badge-warning", overdue: "badge-error" }[due];
  return (
    <span class={`badge ${tone}`}>
      <Icon name="icon-[tabler--calendar-check]" class="h-4 w-4" />
      {t("inventory.field.inspection")}: {dueText(next, today)}
    </span>
  );
}

function LocationCard({ item, today }: { item: ItemWithRelations; today: string }) {
  const hasCoords = item.latitude != null && item.longitude != null;
  const dueStatus = earliestDueStatus(
    item.inspections.map((r) => r.dueDate),
    today,
  );
  const styleTag = item.tags.map((x) => x.tag).find((x) => TAG_STYLES[x.toLowerCase()]);
  const pinIcon = (
    <Icon name={styleTag ? TAG_STYLES[styleTag.toLowerCase()].icon : "icon-[tabler--map-pin]"} />
  ).toString();
  const coords = hasCoords
    ? `${Number(item.latitude).toFixed(6)}, ${Number(item.longitude).toFixed(6)}`
    : null;
  return (
    <InvSection icon="icon-[tabler--map-pin]" title={t("inventory.section.location")}>
      <div class="sm:col-span-2 space-y-2">
        <ViewField hideEmpty label={t("inventory.form.locationText")} value={item.locationText} />
        {hasCoords && (
          <>
            <link rel="stylesheet" href="/css/leaflet.css" />
            <div
              id="location-view-map"
              role="region"
              aria-label={t("inventory.form.mapAria")}
              data-lat={item.latitude}
              data-lng={item.longitude}
              data-status={dueStatus}
              data-icon={pinIcon}
              data-reset-label={t("map.resetView")}
              data-attribution={t("inventory.map.attribution")}
              class="h-56 rounded-box border border-base-300 z-0"
            />
            <script src="/js/location-view.min.js" defer></script>
            <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
              <div class="flex flex-col gap-1 md:flex-row md:gap-4">
                <span
                  class="inline-flex items-center gap-1"
                  title={t("inventory.location.latitude")}
                >
                  <Icon name="icon-[tabler--world-latitude]" class="h-4 w-4 opacity-60" />
                  <span class="sr-only">{t("inventory.location.latitude")}: </span>
                  {Number(item.latitude).toFixed(6)}
                </span>
                <span
                  class="inline-flex items-center gap-1"
                  title={t("inventory.location.longitude")}
                >
                  <Icon name="icon-[tabler--world-longitude]" class="h-4 w-4 opacity-60" />
                  <span class="sr-only">{t("inventory.location.longitude")}: </span>
                  {Number(item.longitude).toFixed(6)}
                </span>
              </div>
              <Menu
                id="menu-location-open"
                label={t("inventory.location.openIn")}
                triggerClass="btn btn-ghost btn-sm min-h-11"
                class="w-64"
                trigger={
                  <>
                    {t("inventory.location.openIn")}{" "}
                    <Icon name="icon-[tabler--chevron-down]" class="h-4 w-4" />
                  </>
                }
              >
                <li>
                  <button
                    type="button"
                    data-url={coords}
                    onclick="navigator.clipboard.writeText(this.dataset.url)"
                  >
                    {t("inventory.location.copyCoords")}
                  </button>
                </li>
                <li class="hidden pointer-coarse:flex">
                  <a href={`geo:${item.latitude},${item.longitude}`}>
                    {t("inventory.location.navigate")}
                  </a>
                </li>
                <li>
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${item.latitude}&mlon=${item.longitude}#map=18/${item.latitude}/${item.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("inventory.location.osm")}
                  </a>
                </li>
                {!item.retiredAt && (
                  <li>
                    <a href={`/inventory/map?focus=${item.id}`}>
                      {t("inventory.location.showOnMap")}
                    </a>
                  </li>
                )}
              </Menu>
            </div>
          </>
        )}
      </div>
    </InvSection>
  );
}

type LendingDetail = typeof lendingItems.$inferSelect & {
  loans: (typeof lendingLoans.$inferSelect & {
    borrower: { firstName: string; lastName: string };
  })[];
};

function LendingCard({
  item,
  lending,
  today,
  canManage,
}: {
  item: ItemWithRelations;
  lending: LendingDetail;
  today: string;
  canManage: boolean;
}) {
  const href = new URL(`/lend/${lending.id}`, env.OIDC_APP_URL).toString();
  const showLink = lending.publicRequestable && !item.retiredAt;
  const available = availableQuantity(item, lending.loans, today);
  const plural = item.quantity > 1;
  const open = lending.loans
    .filter((l) => !l.returnedAt)
    .sort((a, b) => (a.plannedFrom ?? "").localeCompare(b.plannedFrom ?? ""));
  const flags = [
    lending.individualTracking && t("inventory.lending.individualTracking"),
    lending.publicRequestable && t("lend.form.publicRequestable"),
    lending.publicRequestable && lending.timesRequired && t("lend.form.timesRequired"),
  ].filter(Boolean) as string[];
  return (
    <InvSection icon="icon-[tabler--arrows-exchange]" title={t("inventory.section.lending")}>
      <div
        class={`sm:col-span-2 flex items-center gap-4 rounded-box p-4 ${available > 0 ? "bg-success/10 text-success" : "bg-warning/10 text-warning"}`}
      >
        <Icon
          name={available > 0 ? "icon-[tabler--circle-check]" : "icon-[tabler--circle-x]"}
          class="h-10 w-10 shrink-0"
        />
        <div>
          <div class="text-2xl font-bold">
            {plural
              ? `${available} / ${item.quantity}`
              : t(
                  available > 0
                    ? "inventory.lending.statusAvailable"
                    : "inventory.lending.statusUnavailable",
                )}
          </div>
          <div class="text-sm opacity-80">{t("inventory.lending.availableToday")}</div>
        </div>
      </div>
      {flags.length > 0 && (
        <div class="sm:col-span-2 flex flex-wrap gap-1">
          {flags.map((f) => (
            <span class="badge badge-outline">{f}</span>
          ))}
        </div>
      )}
      {lending.publicRequestable && !lending.individualTracking && (
        <ViewField
          label={t("lend.form.maxRequestQuantity")}
          value={String(lending.maxRequestQuantity)}
        />
      )}
      {lending.publicDescription && (
        <div class="sm:col-span-2">
          <ViewField
            label={t("lend.form.publicDescription")}
            value={<PublicDescription html={lending.publicDescription} />}
          />
        </div>
      )}
      {showLink && (
        <div class="sm:col-span-2 flex flex-wrap items-center gap-2">
          <a href={href} target="_blank" rel="noopener" class="btn btn-outline btn-sm min-h-11">
            <Icon name="icon-[tabler--external-link]" class="h-5 w-5" />
            {t("inventory.lending.openForm")}
          </a>
          <button
            type="button"
            class="btn btn-ghost btn-sm min-h-11"
            data-url={href}
            onclick="navigator.clipboard.writeText(this.dataset.url)"
          >
            <Icon name="icon-[tabler--copy]" class="h-5 w-5" />
            {t("lend.form.requestLink")}
          </button>
        </div>
      )}
      <div class="sm:col-span-2">
        <div class="text-sm opacity-60">{t("inventory.lending.openLoans")}</div>
        {open.length === 0 ? (
          <div class="opacity-60">{t("inventory.lending.noOpenLoans")}</div>
        ) : (
          <ul class="mt-1 space-y-1">
            {open.map((l) => {
              const state = loanStatus(l, today);
              const row = `flex flex-wrap items-center gap-2 rounded-box px-2 py-1 min-h-11 ${state === "overdue" ? "bg-error/10" : ""}`;
              const inner = (
                <>
                  <span
                    class={`badge badge-sm ${state === "overdue" ? "badge-error" : state === "active" ? "badge-info" : "badge-ghost"}`}
                  >
                    {t(`lending.overview.status.${state}`)}
                  </span>
                  <span>
                    {personName(l.borrower)}
                    {l.quantity > 1 ? ` (${l.quantity}×)` : ""} ·{" "}
                    {[l.plannedFrom, l.plannedTo].map((d) => (d ? formatDate(d) : "…")).join(" – ")}
                  </span>
                </>
              );
              return (
                <li>
                  {canManage ? (
                    <a
                      class={`${row} hover:bg-base-200`}
                      data-return
                      href={`/inventory/lending/loans/${l.id}`}
                    >
                      {inner}
                    </a>
                  ) : (
                    <div class={row}>{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </InvSection>
  );
}

// Muss nach den statischen Pfaden (/inspections, /search-members) stehen.
// GET /inventory/:id/label — Etikett 99,1 × 67,7 mm (A4-Bogen 2×4); QR zeigt auf den stabilen Kurzlink /i/:id.
inventoryRoutes.get("/:id/label", requireAuth("inventory:read"), async (c) => {
  const returnTo = returnToOf(c);
  const item = await fetchItem(c.req.param("id"));
  if (!item) return c.notFound();
  const { orgName } = await loadOrgConfig();
  const number = sortedNumbers(item)[0];
  // Scan-Hinweis nur, wo der QR anonym zur Anfrageseite führt; interne Gegenstände sollen Fremde nicht zum Scannen einladen.
  const li = await db.query.lendingItems.findFirst({
    where: eq(lendingItems.inventoryItemId, item.id),
  });
  const requestable = !!li?.publicRequestable && !item.retiredAt;
  // Schrift so groß, dass das längste Wort in die ~167 px breite Textspalte passt (Oswald fett ≈ 0,46 em je Zeichen); Browser trennen Deutsch nicht zuverlässig.
  // shortcut: Näherung statt Messung, bei anderer Schrift oder Spaltenbreite den Faktor nachmessen.
  const longestWord = Math.max(...item.name.split(/\s+|(?<=-)/).map((w) => w.length));
  const nameFont = Math.max(13, Math.min(30, Math.floor(167 / (0.46 * longestWord))));
  const color = c.req.query("color") !== "0";
  const accent = color ? "border-primary text-primary" : "border-black";
  const base = `/inventory/${item.id}/label`;
  const toggle = (
    <div class="print:hidden mb-2">
      <ToggleFilter
        items={[
          {
            label: t("inventory.label.color"),
            checked: color,
            href: color ? `${base}?color=0` : base,
          },
        ]}
      />
    </div>
  );
  return c.html(
    <Layout title={item.name} user={c.get("user")!}>
      <div class="max-w-2xl mx-auto print-page">
        <PageHeader
          title={t("inventory.label.title")}
          backHref={withReturnTo(`/inventory/${item.id}`, returnTo)}
          backLabel={item.name}
          actions={
            <HeaderAction
              variant="primary"
              icon="icon-[tabler--printer]"
              label={t("inventory.label.print")}
              onclick="window.print()"
              class="btn-primary"
            />
          }
        />
        <div class="text-sm mb-2 print:hidden">
          <p class="opacity-70">
            {t(requestable ? "inventory.label.hint.public" : "inventory.label.hint.internal")}
          </p>
          <p class="text-xs opacity-50 mt-1">{t("inventory.label.format")}</p>
        </div>
        {toggle}
        <div
          class="print-aushang label-light flex flex-col p-5 border border-base-300 rounded-box bg-white text-black overflow-hidden print:border-0 print:rounded-none"
          style="width:99.1mm;height:67.7mm;print-color-adjust:exact"
        >
          <p
            class={`border-b-2 ${accent} pb-2 text-center text-[11px] font-bold uppercase tracking-[.12em] truncate`}
          >
            {orgName}
          </p>
          <div class="flex flex-1 min-h-0 items-center gap-5">
            <QrCode
              value={new URL(`/i/${item.id}`, env.OIDC_APP_URL).toString()}
              icon="package"
              mono={!color}
              class="w-36 h-36 shrink-0"
              label={t("qr.itemLabel")}
            />
            <div class="min-w-0 leading-tight">
              <p
                class="font-bold break-words line-clamp-3"
                style={`font-family: var(--font-heading); font-size: ${nameFont}px`}
              >
                {item.name}
              </p>
              {number && <p class="font-mono text-sm mt-2 truncate">{number}</p>}
            </div>
          </div>
          {requestable && (
            <p class="text-center">
              <span
                class={`inline-flex items-center gap-2 border-[1.5px] ${accent} rounded-full px-4 py-1 text-xs font-semibold`}
              >
                <Icon name="icon-[tabler--scan]" class="h-4 w-4" />
                {t("inventory.label.scan")}
              </span>
            </p>
          )}
        </div>
      </div>
    </Layout>,
  );
});

inventoryRoutes.get("/:id", requireAuth("inventory:read"), async (c) => {
  const user = c.get("user")!;
  const returnTo = returnToOf(c);
  const item = await fetchItem(c.req.param("id"));
  if (!item) return c.notFound();
  const canManage = user.permissions.has("inventory:manage");
  const today = new Date().toISOString().slice(0, 10);
  const showInspections = hasField(item.enabledFields, "inspection") && item.inspections.length > 0;

  const [lending, records] = await Promise.all([
    canReadLending(user.permissions as Set<string>)
      ? (db.query.lendingItems.findFirst({
          where: eq(lendingItems.inventoryItemId, item.id),
          with: { loans: { with: { borrower: true } } },
        }) as Promise<LendingDetail | undefined>)
      : undefined,
    showInspections
      ? (db.query.inventoryInspectionRecords.findMany({
          where: inArray(
            inventoryInspectionRecords.inspectionId,
            item.inspections.map((r) => r.id),
          ),
          with: { inspection: true, inspector: true, recorder: true },
        }) as Promise<InspectionRecordRow[]>)
      : [],
  ]);
  const status = itemStatus(item, !!lending);
  const assigned = assignmentDisplayList(item);
  const availableToRetire =
    item.quantity - item.retiredQuantity - assigned.reduce((sum, x) => sum + x.quantity, 0);
  const retireAction = canManage ? (
    <RetireAction
      item={item}
      isBatch={item.quantity > 1}
      availableToRetire={availableToRetire}
      returnTo={returnTo}
    />
  ) : undefined;
  const price = item.purchasePrice ? `${item.purchasePrice} €` : null;
  const hasAssignments = hasField(item.enabledFields, "assignments") && assigned.length > 0;
  const customValues = (item.fieldValues ?? []).filter((fv) => fv.value != null && fv.value !== "");
  const hasLocation =
    hasField(item.enabledFields, "location") ||
    !!item.locationText ||
    item.latitude != null ||
    item.longitude != null;
  const hasMaster = !!(item.commissionedAt || price || hasAssignments);
  const hasIds = item.numbers.length > 0 || item.serials.length > 0;
  const cards = [hasMaster, hasIds, customValues.length > 0, hasLocation, !!lending].filter(
    Boolean,
  ).length;
  const plural = item.quantity > 1;
  return c.html(
    <Layout title={item.name} user={user}>
      <PageHeader
        title={
          <>
            {item.name}{" "}
            <span
              class={`badge badge-sm ${status === "retired" ? "badge-neutral" : status === "lendable" ? "badge-info" : "badge-success"}`}
            >
              {t(`inventory.status.${status}`)}
            </span>
          </>
        }
        backHref="/inventory"
        returnTo={returnTo}
        actions={
          <>
            <HeaderAction
              icon="icon-[tabler--qrcode]"
              label={t("inventory.label.menu")}
              href={withReturnTo(`/inventory/${item.id}/label`, returnTo)}
              class="btn-outline"
              hideLabel="hidden"
            />
            <DetailActions
              editHref={
                canManage ? withReturnTo(`/inventory/${item.id}/edit`, returnTo) : undefined
              }
              remove={retireAction}
            />
          </>
        }
      />
      {item.retiredAt && (
        <div class="alert alert-warning max-w-2xl mb-4">
          {t("inventory.retire.retiredNotice", { date: formatDate(item.retiredAt) })}
          {item.retiredReason ? ` — ${item.retiredReason}` : ""}
        </div>
      )}
      <div class="mb-6 flex flex-wrap items-center gap-2">
        {showInspections && (
          <a href="#inspections" class="no-underline">
            <InspectionBadge item={item} today={today} />
          </a>
        )}
        {item.tags.length > 0 && (
          <span class="flex flex-wrap gap-1 [&_.badge]:h-auto [&_.badge]:min-h-5 [&_.badge]:py-0.5">
            <TagBadges tags={item.tags.map((tg) => tg.tag)} />
          </span>
        )}
        {plural && (
          <span class="badge badge-outline">
            {t("inventory.form.quantity")}: {item.quantity}
          </span>
        )}
      </div>
      <div class={`gap-6 max-w-5xl ${cards > 1 ? "lg:columns-2" : ""}`}>
        {hasMaster && (
          <InvSection icon="icon-[tabler--info-circle]" title={t("inventory.section.master")}>
            <ViewField
              hideEmpty
              label={t("inventory.form.commissionedAt")}
              value={item.commissionedAt ? formatDate(item.commissionedAt) : null}
            />
            <ViewField hideEmpty label={t("inventory.form.purchasePrice")} value={price} />
            {hasAssignments && (
              <ViewField
                label={t("inventory.form.assignedMember")}
                value={
                  <span class="flex flex-wrap gap-1">
                    {assigned.map((a) => (
                      <span class="badge badge-ghost">
                        {plural ? `${a.name} (${a.quantity}×)` : a.name}
                      </span>
                    ))}
                  </span>
                }
              />
            )}
          </InvSection>
        )}
        {hasIds && (
          <InvSection icon="icon-[tabler--barcode]" title={t("inventory.section.identification")}>
            <BadgeList
              label={t(
                plural ? "inventory.form.inventoryNumbers" : "inventory.form.inventoryNumber",
              )}
              values={sortedNumbers(item)}
            />
            <BadgeList
              label={t(plural ? "inventory.form.serialNumbers" : "inventory.form.serialNumber")}
              values={sortedSerials(item)}
            />
          </InvSection>
        )}
        {customValues.length > 0 && (
          <InvSection icon="icon-[tabler--list-details]" title={t("inventory.section.custom")}>
            {customValues
              .sort((a, b) => a.fieldDef.name.localeCompare(b.fieldDef.name, "de"))
              .map((fv) => (
                <ViewField
                  hideEmpty
                  label={fv.fieldDef.name}
                  value={
                    fv.fieldDef.type === "boolean"
                      ? t(fv.value === "1" ? "common.yes" : "common.no")
                      : fv.fieldDef.type === "date"
                        ? formatDate(fv.value!)
                        : fv.value
                  }
                />
              ))}
          </InvSection>
        )}
        {hasLocation && <LocationCard item={item} today={today} />}
        {lending && (
          <LendingCard
            item={item}
            lending={lending}
            today={today}
            canManage={user.permissions.has("lending:manage")}
          />
        )}
      </div>
      {showInspections && (
        <div id="inspections">
          <InspectionList
            item={item}
            records={records}
            canInspect={user.permissions.has("inventory:inspect") && !item.retiredAt}
            today={today}
          />
        </div>
      )}
      {item.notes && (
        <div class="mt-6 max-w-5xl">
          <InvSection icon="icon-[tabler--notes]" title={t("inventory.form.notes")}>
            <p class="whitespace-pre-line">{item.notes}</p>
          </InvSection>
        </div>
      )}
    </Layout>,
  );
});
