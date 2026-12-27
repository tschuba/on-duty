import { ConfirmDialog } from "../components/confirm-dialog.js";
import { Hono } from "hono";
import { desc, eq, ilike } from "drizzle-orm";
import { cashEntries } from "../db/schema/index.js";
import { db } from "../db/index.js";
import { events, users } from "../db/schema/index.js";
import { Field, ViewField, ViewGrid } from "../components/field.js";
import { Section } from "../components/section.js";
import { FormCard } from "../components/public-form.js";
import { HelpLink } from "../components/help-link.js";
import { Icon } from "../components/icon.js";
import { FilterDialog, navFilterLabels } from "../components/filter-dialog.js";
import { PageSearch } from "../components/page-search.js";
import { ChipInput } from "../components/chip-input.js";
import { EntityPicker, PickerOptions } from "../components/entity-picker.js";
import { CashSettingsForm } from "../components/cash-settings-form.js";
import { OpenCashWizard, type OpenError, type OpenValues } from "../components/open-cash-wizard.js";
import { cutoffFromStart } from "../lib/fiscal-start.js";
import { Layout } from "../components/layout.js";
import {
  ActionMenu,
  DetailActions,
  HeaderAction,
  FormActions,
  PageHeader,
} from "../components/page-header.js";
import { RowAction } from "../components/row-action.js";
import { StatCard, StatGrid } from "../components/stat-card.js";
import { StatsBar, SummaryBadge } from "../components/stats-bar.js";
import { TitleSwitch, type TitleSwitchItem } from "../components/title-switch.js";
import { QuickRangeFilter } from "../components/quick-range-filter.js";
import { Pager } from "../components/pager.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { t } from "../i18n/index.js";
import { setFlash } from "../lib/flash.js";
import { Overlay, OverlayCancel, OverlayContent } from "../components/overlay.js";
import { isOverlayRequest, overlayRedirect, overlayTrigger } from "../lib/overlay-response.js";
import { formatDate } from "../lib/format.js";
import { formatDay, resolveTimezone } from "../lib/datetime.js";
import { loadOrgConfig } from "../lib/org-config.js";
import { trimmed } from "../lib/forms.js";
import { returnToOf, safeReturnTo, withReturnTo } from "../lib/return-to.js";
import { rowClick } from "../components/row-link.js";
import { buildListUrl, parsePagination, PAGE_SIZE_OPTIONS } from "../lib/list-query.js";
import { parseRange, rangePresets, type RangePreset } from "../lib/quick-range.js";
import {
  CashError,
  csvCell,
  createCashEvent,
  deleteCashEvent,
  listCashEvents,
  updateCashEvent,
  type CashEventRow,
  cashDate,
  todayStr,
  balanceAt,
  bookDonation,
  carryPreview,
  closeYear,
  reopenYear,
  yearLog,
  yearReport,
  type YearReport,
  cancelEntry,
  cashEventSummary,
  cashPerms,
  countUnbookedDonations,
  createEntry,
  currentYear,
  hasCash,
  listEntries,
  listTags,
  listYears,
  loadCashSettings,
  isUuid,
  loadEntry,
  nextYearLabel,
  openCash,
  openReceivablesAt,
  payEntry,
  resolveTagChips,
  saveCashSettings,
  startWithZero,
  tagUsage,
  updateOpenEntry,
  updateTag,
  validateSettings,
  yearResult,
  type CashSettings,
  type Direction,
  NO_TAG,
} from "../lib/cash.js";

export const cashRoutes = new Hono<{ Variables: Variables }>();

const read = requireAuth(cashPerms("read"));
const report = requireAuth(cashPerms("report"));
const manage = requireAuth(cashPerms("manage"));

const eur = (v: number | string) =>
  `${(Number(v) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const STATUSES = ["open", "booked", "reversed", "cancelled"] as const;

function errText(e: unknown): string {
  if (e instanceof CashError) return t(`cash.error.${e.code}` as never, (e.data ?? {}) as never);
  throw e;
}

const num = (s: string) => Number(s.replace(",", "."));
// Betrag mit optionalem Vorzeichen: „-5“/„−5“ = Ausgabe, „+5“ = Einnahme, ohne Vorzeichen keine Aussage.
function signedAmount(s: string): { value: number; sign: Direction | "" } {
  const m = /^\s*([-−–+])?\s*(.*)$/s.exec(s);
  const sign = !m?.[1] ? "" : m[1] === "+" ? "income" : "expense";
  return { value: num(m?.[2] ?? ""), sign };
}

// Betrag mit Vorzeichen als Zahl (ohne Vorzeichen = positiv); NaN bei ungültiger Eingabe.
const signedNum = (s: string) => {
  const a = signedAmount(s);
  return a.sign === "expense" ? -a.value : a.value;
};

// ── Formular ────────────────────────────────────────────────────────────────

type TagRow = {
  id: string;
  name: string;
  direction: Direction | null;
  active: boolean;
  meaning: string | null;
  uses?: number;
};
type ItemValues = { key: string; amount: string; description: string; tagIds: string[] };
type FormValues = {
  bookingDate: string;
  description: string;
  receiptRef: string;
  eventRef: string;
  newEvent: string;
  paid: boolean;
  paidDate: string;
  items: ItemValues[];
};

const BADGE = "badge-ghost";
// Schnellauswahl: die meistgenutzten Kategorien (Gleichstand: Name); alle übrigen erscheinen nur beim Tippen im Dropdown.
const QUICK_TAGS = 6;
const quickKeys = (tags: TagRow[]) =>
  new Set(
    tags
      .filter((x) => x.active && x.meaning !== "opening" && x.meaning !== "deposit")
      .sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name, "de"))
      .slice(0, QUICK_TAGS)
      .map((x) => x.id),
  );
const withUses = async (tags: TagRow[]): Promise<TagRow[]> => {
  const u = await tagUsage();
  return tags.map((x) => {
    const n = u.get(x.id);
    return { ...x, uses: n ? n.income + n.expense : 0 };
  });
};
const presetsOf = (tags: TagRow[]) =>
  tags
    .filter((x) => x.active && x.meaning !== "opening" && x.meaning !== "deposit")
    .map((x) => ({ key: x.id, label: x.name, badge: BADGE, direction: x.direction }));
// Gelöschte/inaktive Tags bleiben als Chip erhalten, damit Bearbeiten sie nicht stillschweigend verliert.
// Anfangsbestand/Kaution vergibt nur das System: nicht als Auswahl, nur wenn die Position sie schon trägt.
const allPresets = (tags: TagRow[], keep: string[] = []) =>
  tags
    .filter((x) => (x.meaning !== "opening" && x.meaning !== "deposit") || keep.includes(x.id))
    .map((x) => ({ key: x.id, label: x.name, badge: BADGE, direction: x.direction }));

function ItemRow({ item, tags }: { item: ItemValues; tags: TagRow[] }) {
  // Das große Betragsfeld gilt mit und ohne Aufteilung.
  return (
    <div
      class="grid grid-cols-1 gap-3 items-start md:grid-cols-[14rem_minmax(0,1fr)] group-data-[split=1]/items:rounded-box group-data-[split=1]/items:border group-data-[split=1]/items:border-base-300 group-data-[split=1]/items:bg-base-100 group-data-[split=1]/items:p-3"
      data-item
    >
      <div class="col-span-full flex items-center justify-between group-data-[split=0]/items:hidden">
        <span class="text-sm font-semibold opacity-70 [counter-increment:pos] after:ml-1 after:content-[counter(pos)]">
          {t("cash.form.position")}
        </span>
        <button
          type="button"
          class="btn btn-ghost btn-xs btn-square"
          aria-label={t("cash.form.removeItem")}
          title={t("cash.form.removeItem")}
          onclick="var r=this.closest('[data-item]');var w=r.closest('#cash-items-wrap'),n=w.querySelectorAll('[data-item]').length;if(n>1){r.remove();if(n==2)w.dataset.split='0';window.cashSummary&&window.cashSummary()}"
        >
          <Icon name="icon-[tabler--trash]" class="w-4 h-4" />
        </button>
      </div>
      <Field label={t("cash.form.amount")} required floating={false}>
        <label class="input w-full max-w-full h-14 md:h-16 text-2xl md:text-3xl font-semibold">
          <input
            type="text"
            inputmode="decimal"
            name={`amount_${item.key}`}
            value={item.amount}
            class="grow w-0 min-w-0 tabular-nums text-right"
            data-amount
            placeholder="±0,00"
          />
          <span class="opacity-60">€</span>
        </label>
      </Field>
      <div class="min-w-0 max-md:[&_.chip-presets]:hidden max-md:[&_[data-chip-input]:focus-within_.chip-presets]:flex max-md:[&_.chip-presets]:flex-nowrap max-md:[&_.chip-presets]:overflow-x-auto max-md:[&_.chip-preset]:shrink-0">
        <ChipInput
          name={`tags_${item.key}`}
          label={t("cash.form.tags")}
          placeholder={t("cash.form.tagsPlaceholder")}
          values={item.tagIds}
          presets={allPresets(tags, item.tagIds)}
          quickKeys={[...quickKeys(tags)]}
          suggestionsFrom="#cash-tag-names"
          caseSensitive={false}
        />
        <Field
          label={t("cash.form.itemDescription")}
          class="mt-2 group-data-[split=0]/items:hidden"
        >
          <input
            type="text"
            name={`desc_${item.key}`}
            value={item.description}
            class="input w-full"
            placeholder={t("cash.form.itemDescription")}
          />
        </Field>
      </div>
    </div>
  );
}

// Betragsfarbe nach Vorzeichen; stornierte/gegengebuchte Buchungen bleiben neutral und durchgestrichen.
const amountTone = (amount: number | string, status: string) =>
  status === "cancelled" || status === "reversed"
    ? "opacity-50 line-through"
    : Number(amount) > 0
      ? "text-success"
      : "text-error";
// Betrag mit Vorzeichen für die Anzeige („+5,00 €“, „−3,00 €“).
const signedEur = (v: number | string) => `${Number(v) < 0 ? "−" : "+"}${eur(Math.abs(Number(v)))}`;
const SET_DATE = (id: string, offset: number) =>
  `var d=new Date();d.setDate(d.getDate()+(${offset}));document.getElementById('${id}').value=d.toLocaleDateString('sv')`;

export const SUMMARY_SCRIPT = (labels: string) => `(function(){
  var L=${labels};
  // Betrag ohne Vorzeichen (NaN, wenn keine Zahl).
  window.cashAmt=function(i){var n=parseFloat(i.value.trim().replace(/^[-−–+] */,'').replace(',','.'));return isFinite(n)?n:NaN};
  // Betrag mit Vorzeichen (ohne Vorzeichen = positiv).
  window.cashSigned=function(i){var n=window.cashAmt(i),c=i.value.trim().charAt(0);return(c==='-'||c==='\u2212'||c==='\u2013')?-n:n};
  var eur=function(v){return v.toLocaleString('de-DE',{style:'currency',currency:'EUR'})};
  var tone=function(el,v){el.classList.toggle('text-success',v>0);el.classList.toggle('text-error',v<0)};
  window.cashSummary=function(){
    var f=document.getElementById('cash-form'); if(!f) return;
    var s=0,any=false; f.querySelectorAll('[data-amount]').forEach(function(i){var n=window.cashSigned(i);if(isFinite(n)){s+=n;any=true}});
    s=Math.round(s*100)/100;
    var ct=document.getElementById('cash-total'); if(ct){ct.textContent=eur(s);tone(ct,s)}
    if(window.cashDerive)window.cashDerive(any&&s===0);
    document.querySelectorAll('[data-sum-amount]').forEach(function(a){
      a.textContent=(s>0?'+':s<0?'\u2212':'')+eur(Math.abs(s)); tone(a,s);
    });
    var dt=f.querySelector('[name=bookingDate]').value;
    var sd=f.querySelector('[data-sum-short]');
    f.querySelector('[data-sum-date]').textContent=dt?new Date(dt+'T00:00').toLocaleDateString('de-DE'):'';
    var tg=[].slice.call(f.querySelectorAll('[data-chip]')).map(function(c){return c.dataset.label||c.dataset.chip});
    f.querySelector('[data-sum-tags]').textContent=tg.join(', ');
    var p=f.querySelector('[type=checkbox][name=paid]'); f.querySelector('[data-sum-paid]').textContent=p?(p.checked?L.paid:L.open):'';
    if(sd) sd.textContent=tg.join(', ');
  };
  document.addEventListener('click',function(e){if(e.target.closest('.chip-remove,.chip-preset,[data-item] button'))setTimeout(window.cashSummary,0)});
  // Warnungen (keine Fehler): Kategorie mit fester Art widerspricht dem Vorzeichen ihrer Position; Gesamtbetrag 0.
  var f0=document.getElementById('cash-form');
  window.cashDerive=function(zero){
    if(!f0)return;
    var bad=[];
    f0.querySelectorAll('[data-item]').forEach(function(row){
      var inp=row.querySelector('[data-amount]'),n=inp?window.cashSigned(inp):NaN;
      var dir=isFinite(n)&&n!==0?(n>0?'income':'expense'):'';
      var r=row.querySelector('[data-chip-input]'),ps=r&&r.dataset.presets?JSON.parse(r.dataset.presets):[];
      row.querySelectorAll('[data-chip]').forEach(function(c){
        var p=ps.filter(function(x){return x.key===c.dataset.chip})[0];
        var on=!!(p&&p.direction&&dir&&p.direction!==dir);
        if(on)bad.push({name:p.label,kind:p.direction,other:dir});
        c.classList.toggle('badge-warning',on);c.classList.toggle('badge-soft',on);
        var m=c.querySelector('[data-warn]');
        if(on&&!m){m=document.createElement('span');m.dataset.warn='1';m.textContent='\u26A0';m.setAttribute('aria-hidden','true');c.insertBefore(m,c.firstChild)}
        if(!on&&m)m.remove();
      });
    });
    var cw=f0.querySelector('[data-cat-warning]');
    if(cw){
      var txt=bad.length?L.catSign.replace('{name}',bad[0].name).replace('{kind}',L[bad[0].kind]).replace('{other}',L[bad[0].other]):'';
      cw.textContent=txt?'\u26A0 '+txt:'';cw.classList.toggle('hidden',!txt);
    }
    var zw=f0.querySelector('[data-zero-warning]'); if(zw)zw.classList.toggle('hidden',!zero);
  };
  if(f0)f0.addEventListener('chip:change',function(){window.cashSummary()});
  window.cashSummary();
})();`;

function EntryForm({
  values,
  tags,
  eventLabel,
  action,
  id,
  error,
  lockPaid,
  saveAndNew,
}: {
  values: FormValues;
  tags: TagRow[];
  eventLabel: string;
  action: string;
  id: string;
  error?: string;
  lockPaid?: boolean;
  saveAndNew?: boolean;
}) {
  const split = values.items.length > 1;
  const moreOpen = !!(values.receiptRef || values.eventRef || values.newEvent);
  return (
    <form
      id={id}
      method="post"
      action={action}
      class="mx-auto max-w-2xl xl:max-w-5xl grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_18rem] gap-4 items-start pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0"
      oninput="cashSummary()"
      onchange="cashSummary()"
    >
      <div class="flex flex-col gap-3 md:gap-4 min-w-0">
        {error && (
          <div class="alert alert-error" role="alert">
            {error}
          </div>
        )}
        <script
          type="application/json"
          id="cash-tag-names"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(
              presetsOf(tags)
                .filter((p) => !quickKeys(tags).has(p.key))
                .map((p) => p.label),
            ).replace(/</g, "\\u003c"),
          }}
        />
        <FormCard compact>
          <div
            id="cash-items-wrap"
            class="group/items flex flex-col gap-3"
            data-split={split ? "1" : "0"}
          >
            <div id="cash-items" class="flex flex-col gap-3 [counter-reset:pos]">
              {values.items.map((it) => (
                <ItemRow item={it} tags={tags} />
              ))}
            </div>
            <button
              type="button"
              class="link link-primary text-sm self-start group-data-[split=1]/items:hidden"
              onclick="this.closest('#cash-items-wrap').dataset.split='1';document.querySelector('#cash-items-wrap [data-add-item]').click()"
            >
              <Icon name="icon-[tabler--plus]" class="w-4 h-4 inline" /> {t("cash.form.split")}
            </button>
            <p
              class="alert alert-warning alert-soft border-warning text-sm text-base-content hidden"
              role="status"
              data-cat-warning
            />
            <p
              class="alert alert-warning alert-soft border-warning text-sm text-base-content hidden"
              role="alert"
              data-zero-warning
            >
              {t("cash.form.zeroTotal")}
            </p>
            <div class="flex flex-col gap-3 group-data-[split=0]/items:hidden">
              <button
                type="button"
                data-add-item
                class="btn btn-outline btn-sm self-start"
                hx-get="/cash/item-row"
                hx-vals="js:{i: Date.now()}"
                hx-target="#cash-items"
                hx-swap="beforeend"
              >
                <Icon name="icon-[tabler--plus]" class="w-4 h-4" />
                {t("cash.form.addItem")}
              </button>
              <p class="text-xs opacity-70">{t("cash.form.tagsHint")}</p>
              <div class="flex justify-between items-center border-t border-base-300 pt-3 font-semibold">
                <span>{t("cash.form.total")}</span>
                <output id="cash-total" class="tabular-nums">
                  {values.items
                    .reduce((a, i) => a + (signedNum(i.amount) || 0), 0)
                    .toLocaleString("de-DE", { style: "currency", currency: "EUR" })}
                </output>
              </div>
            </div>
          </div>
        </FormCard>
        <FormCard compact>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
            <div>
              <Field label={t("cash.form.bookingDate")} required>
                <input
                  type="date"
                  id="cash-bookingDate"
                  name="bookingDate"
                  value={values.bookingDate}
                  class="input w-full"
                />
              </Field>
              <div class="flex gap-2 mt-2">
                <button
                  type="button"
                  class="btn btn-xs btn-outline"
                  onclick={SET_DATE("cash-bookingDate", 0)}
                >
                  {t("common.today")}
                </button>
                <button
                  type="button"
                  class="btn btn-xs btn-outline"
                  onclick={SET_DATE("cash-bookingDate", -1)}
                >
                  {t("cash.form.yesterday")}
                </button>
              </div>
            </div>
            <div class="md:self-start">
              <Field label={t("cash.form.description")}>
                <input
                  type="text"
                  name="description"
                  value={values.description}
                  class="input w-full"
                  placeholder={t("cash.form.description")}
                />
              </Field>
            </div>
          </div>
          {!lockPaid && (
            <div
              class="border-t border-base-300 pt-3"
              onchange="var on=this.querySelector('[type=checkbox]').checked;this.querySelector('[data-paid-more]').classList.toggle('hidden',!on);this.querySelector('[name=paidDate]').disabled=!on"
            >
              <input type="hidden" name="paid" value="0" />
              <label class="label cursor-pointer justify-between gap-2 pointer-coarse:min-h-11">
                <span class="font-semibold text-base-content">{t("cash.form.paidToggle")}</span>
                <input
                  type="checkbox"
                  name="paid"
                  value="1"
                  class="toggle toggle-success"
                  checked={values.paid}
                />
              </label>
              <div data-paid-more class={`mt-2${values.paid ? "" : " hidden"}`}>
                <p class={`text-sm opacity-70${values.paidDate ? " hidden" : ""}`} data-paid-hint>
                  {t("cash.form.paidOnBooking")} ·{" "}
                  <button
                    type="button"
                    class="link link-primary"
                    onclick="var m=this.closest('[data-paid-more]');m.querySelector('[data-paid-date]').classList.remove('hidden');m.querySelector('[data-paid-hint]').classList.add('hidden')"
                  >
                    {t("cash.form.otherDate")}
                  </button>
                </p>
                <div data-paid-date class={values.paidDate ? "" : "hidden"}>
                  <Field label={t("cash.form.paidDate")}>
                    <input
                      type="date"
                      id="cash-paidDate"
                      name="paidDate"
                      value={values.paidDate}
                      max={todayStr()}
                      min={values.bookingDate || undefined}
                      disabled={!values.paid}
                      class="input w-full"
                    />
                  </Field>
                </div>
              </div>
            </div>
          )}
        </FormCard>
        <details
          class="collapse collapse-arrow bg-base-200 border border-base-content/15 shadow-sm"
          open={moreOpen}
        >
          <summary class="collapse-title font-semibold">
            {t("cash.form.moreDetails")}{" "}
            <span class="font-normal opacity-60 text-sm">({t("cash.form.optional")})</span>
          </summary>
          <div class="collapse-content grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4 pt-2">
            <Field label={t("cash.form.receiptRef")}>
              <input
                type="text"
                name="receiptRef"
                value={values.receiptRef}
                class="input w-full"
                placeholder={t("cash.form.receiptRef")}
              />
            </Field>
            <div class="md:col-span-2" id="cash-event-picker">
              <p class="fieldset-legend">{t("cash.form.event")}</p>
              <EntityPicker
                id="cash-eventRef"
                name="eventRef"
                searchUrl="/cash/search-events"
                selectedId={values.eventRef || undefined}
                selectedName={eventLabel || undefined}
                placeholder={t("cash.form.eventPlaceholder")}
                suggest
              />
              <input type="hidden" name="newEvent" id="cash-newEvent" value={values.newEvent} />
              <script
                dangerouslySetInnerHTML={{
                  __html: `(function(){
              var root=document.getElementById('cash-event-picker'), nw=document.getElementById('cash-newEvent'), pk=root.querySelector('[data-picker]');
              var inp=pk.querySelector('.picker-input'), clr=pk.querySelector('.picker-clear');
              if(nw.value){inp.value=nw.value;inp.readOnly=true;clr.hidden=false;}
              pk.addEventListener('picker:create',function(){nw.value=inp.value.trim();inp.readOnly=true;clr.hidden=false;window.cashSummary&&window.cashSummary();});
              pk.addEventListener('picker:select',function(){nw.value='';window.cashSummary&&window.cashSummary();});
              pk.addEventListener('picker:clear',function(){nw.value='';window.cashSummary&&window.cashSummary();});
            })();`,
                }}
              />
            </div>
          </div>
        </details>
      </div>
      <aside
        class="card bg-base-200 border border-base-content/15 shadow-sm xl:sticky xl:top-[calc(var(--nav-h)+var(--header-h)+1rem)] hidden xl:block"
        aria-live="polite"
      >
        <div class="card-body gap-2">
          <h2 class="text-sm opacity-70">{t("cash.form.summary")}</h2>
          <div class="text-3xl font-bold tabular-nums" data-sum-amount>
            0,00 €
          </div>
          <ul class="text-sm space-y-1 opacity-80">
            <li data-sum-date />
            <li data-sum-tags />
            <li data-sum-paid />
          </ul>
        </div>
      </aside>
      <div class="md:hidden fixed inset-x-0 bottom-0 z-30 bg-base-200 border-t border-base-content/15 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] flex items-center gap-3">
        <div class="grow min-w-0">
          <div class="text-xs opacity-60 truncate" data-sum-short />
          <div class="text-xl font-bold tabular-nums leading-tight" data-sum-amount>
            0,00 €
          </div>
        </div>
        {saveAndNew && (
          <button
            type="submit"
            name="_action"
            value="save_and_new"
            class="btn btn-outline btn-primary btn-square"
            aria-label={t("common.saveAndNew")}
            title={t("common.saveAndNew")}
          >
            <Icon name="icon-[tabler--stack-plus]" class="w-5 h-5" />
          </button>
        )}
        <button type="submit" class="btn btn-primary px-6">
          <Icon name="icon-[tabler--check]" class="w-5 h-5" />
          {t("common.save")}
        </button>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: SUMMARY_SCRIPT(
            JSON.stringify({
              income: t("cash.direction.income"),
              expense: t("cash.direction.expense"),
              paid: t("cash.form.paid"),
              open: t("cash.form.open"),
              catSign: t("cash.form.catSign"),
            }),
          ),
        }}
      />
    </form>
  );
}

const emptyItem = (key: string): ItemValues => ({ key, amount: "", description: "", tagIds: [] });

// Anzeigename der gewählten Veranstaltung (`e:<Termin-ID>` / `c:<Kassen-Veranstaltung-ID>`); freier Name hat Vorrang.
async function eventLabelOf(ref: string, newEvent = ""): Promise<string> {
  if (newEvent) return newEvent;
  if (ref.startsWith("e:")) {
    const id = ref.slice(2);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return ""; // ungültige ID (z. B. manipulierte URL): kein Label statt DB-Fehler
    return (
      (await db.select({ title: events.title }).from(events).where(eq(events.id, id)).limit(1))[0]
        ?.title ?? ""
    );
  }
  if (ref.startsWith("c:"))
    return (await listCashEvents()).find((x) => x.id === ref.slice(2))?.name ?? "";
  return "";
}

async function formData(v: FormValues) {
  return {
    tags: await withUses((await listTags()) as TagRow[]),
    eventLabel: await eventLabelOf(v.eventRef, v.newEvent),
  };
}

function parseForm(body: Record<string, any>): FormValues {
  const keys = [
    ...new Set(
      Object.keys(body)
        .filter((k) => /^(amount|desc|tags)_/.test(k))
        .map((k) => k.replace(/^[a-z]+_/, "")),
    ),
  ];
  const arr = (v: unknown) => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map(String);
  return {
    bookingDate: trimmed(body, "bookingDate"),
    description: trimmed(body, "description"),
    receiptRef: trimmed(body, "receiptRef"),
    eventRef: trimmed(body, "eventRef"),
    newEvent: trimmed(body, "newEvent"),
    paid: body.paid !== "0",
    paidDate: trimmed(body, "paidDate"),
    items: (keys.length ? keys : ["0"]).map((key) => ({
      key,
      amount: String(body[`amount_${key}`] ?? "").trim(),
      description: String(body[`desc_${key}`] ?? "").trim(),
      tagIds: arr(body[`tags_${key}`]),
    })),
  };
}

// Wandelt Formularwerte in Eingabe um; neue Tags werden angelegt (alles in einer Transaktion mit dem Buchen).
// Jede Position trägt ihr Vorzeichen (ohne Vorzeichen = positiv = Einnahme, auch ohne JavaScript); neue Kategorien erhalten die Art ihrer Position.
async function submit<T>(
  v: FormValues,
  userId: string,
  run: (
    items: { amount: number; description: string; tagIds: string[] }[],
    tx: any,
    eventRef: string,
  ) => Promise<T>,
): Promise<T> {
  const parsed = v.items.map((it) => ({ it, value: signedNum(it.amount) }));
  if (parsed.some((p) => !Number.isFinite(p.value))) throw new CashError("invalidAmount");
  return db.transaction(async (tx) => {
    const items = [];
    for (const { it, value } of parsed) {
      // `new:?:Name` = neue Kategorie, deren Art beim Tippen noch offen war.
      const tagIds = it.tagIds.map((x) =>
        x.replace(/^new:\?:/, `new:${value < 0 ? "expense" : "income"}:`),
      );
      items.push({
        amount: value,
        description: it.description,
        tagIds: await resolveTagChips(tagIds, userId, tx),
      });
    }
    const eventRef = v.newEvent
      ? `c:${await createCashEvent({ name: v.newEvent }, tx)}`
      : v.eventRef;
    return run(items, tx, eventRef);
  });
}

// Suche für die Veranstaltungs-Auswahl: Termine (neueste zuerst, mit Datum) und Veranstaltungen ohne Termin; ab dem ersten Zeichen, leer = jüngste Vorschläge.
cashRoutes.get("/search-events", manage, async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const tz = resolveTimezone();
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const dated = await db
    .select({ id: events.id, title: events.title, startsAt: events.startsAt })
    .from(events)
    .where(q ? ilike(events.title, like) : undefined)
    .orderBy(desc(events.startsAt))
    .limit(q ? 20 : 8);
  const free = (await listCashEvents())
    .filter((e) => !e.eventId && (!q || e.name.toLowerCase().includes(q.toLowerCase())))
    .slice(0, q ? 20 : 5);
  const exact = [...dated.map((e) => e.title), ...free.map((e) => e.name)].some(
    (n) => n.toLowerCase() === q.toLowerCase(),
  );
  return c.html(
    <>
      <PickerOptions
        heading={t("cash.form.eventsWithDate")}
        options={dated.map((e) => ({
          id: `e:${e.id}`,
          name: e.title,
          sub: formatDay(e.startsAt, tz),
        }))}
      />
      <PickerOptions
        heading={t("cash.form.eventsWithoutDate")}
        options={free.map((e) => ({
          id: `c:${e.id}`,
          name: e.name,
          sub: e.from ? formatDate(e.from) : undefined,
        }))}
      />
      {dated.length + free.length === 0 && !q && (
        <li class="px-3 py-2 text-sm opacity-60">{t("cash.form.eventHint")}</li>
      )}
      {q && !exact && (
        <PickerOptions options={[]} createLabel={t("cash.form.eventCreate", { name: q })} />
      )}
    </>,
  );
});

cashRoutes.get("/item-row", manage, async (c) => {
  const tags = await withUses((await listTags()) as TagRow[]);
  return c.html(
    <ItemRow item={emptyItem(String(Number(c.req.query("i")) || Date.now()))} tags={tags} />,
  );
});

cashRoutes.get("/new", manage, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  if (!(await currentYear())) return c.redirect("/cash");
  const qDate = c.req.query("date") ?? "";
  const values: FormValues = {
    bookingDate: /^\d{4}-\d{2}-\d{2}$/.test(qDate) ? qDate : todayStr(),
    description: "",
    receiptRef: "",
    eventRef: c.req.query("event") ? `e:${c.req.query("event")}` : "",
    newEvent: "",
    paid: true,
    paidDate: "",
    items: [emptyItem("0")],
  };
  const { tags, eventLabel } = await formData(values);
  return c.html(
    <Layout title={t("cash.newEntry")} user={user}>
      <PageHeader
        title={t("cash.newEntry")}
        backHref="/cash"
        returnTo={returnTo}
        backLabel={t("common.backToList")}
        actions={
          <FormActions formId="cash-form" cancelHref={returnTo ?? "/cash"} saveAndNew mobileBar />
        }
      />
      <EntryForm
        values={values}
        tags={tags}
        eventLabel={eventLabel}
        action={withReturnTo("/cash/new", returnTo)}
        id="cash-form"
        saveAndNew
      />
    </Layout>,
  );
});

cashRoutes.post("/new", manage, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const body = await c.req.parseBody({ all: true });
  const v = parseForm(body);
  try {
    await submit(v, user.id, (items, tx, eventRef) =>
      createEntry(
        {
          bookingDate: v.bookingDate,
          paid: v.paid,
          paidDate: v.paidDate || null,
          description: v.description,
          receiptRef: v.receiptRef,
          eventRef,
          items,
        },
        { userId: user.id },
        tx,
      ),
    );
  } catch (e) {
    const { tags, eventLabel } = await formData(v);
    return c.html(
      <Layout title={t("cash.newEntry")} user={user}>
        <PageHeader
          title={t("cash.newEntry")}
          backHref="/cash"
          returnTo={returnTo}
          actions={
            <FormActions formId="cash-form" cancelHref={returnTo ?? "/cash"} saveAndNew mobileBar />
          }
        />
        <EntryForm
          values={v}
          tags={tags}
          eventLabel={eventLabel}
          action={withReturnTo("/cash/new", returnTo)}
          id="cash-form"
          saveAndNew
          error={errText(e)}
        />
      </Layout>,
      422,
    );
  }
  setFlash(c, t("cash.flash.saved"), "success");
  if (body._action === "save_and_new")
    return c.redirect(
      withReturnTo(`/cash/new?date=${encodeURIComponent(v.bookingDate)}`, returnTo),
    );
  return c.redirect(returnTo ?? "/cash");
});

cashRoutes.get("/:id/edit", manage, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const e = await loadEntry(c.req.param("id"));
  if (!e || e.status !== "open") return c.redirect(returnTo ?? "/cash");
  const ce = e.cashEventId
    ? (await listCashEvents()).find((x) => x.id === e.cashEventId)
    : undefined;
  const values: FormValues = {
    bookingDate: e.bookingDate,
    description: e.description ?? "",
    receiptRef: e.receiptRef ?? "",
    eventRef: ce ? (ce.eventId ? `e:${ce.eventId}` : `c:${ce.id}`) : "",
    newEvent: "",
    paid: false,
    paidDate: "",
    items: e.items.map((i) => ({
      key: i.id,
      amount: String(i.amount).replace(".", ","),
      description: i.description ?? "",
      tagIds: i.tagIds,
    })),
  };
  const { tags, eventLabel } = await formData(values);
  return c.html(
    <Layout title={t("cash.editEntry")} user={user}>
      <PageHeader
        title={t("cash.editEntry")}
        backHref="/cash"
        returnTo={returnTo}
        actions={<FormActions formId="cash-form" cancelHref={returnTo ?? "/cash"} mobileBar />}
      />
      <EntryForm
        values={values}
        tags={tags}
        eventLabel={eventLabel}
        action={withReturnTo(`/cash/${e.id}/edit`, returnTo)}
        id="cash-form"
        lockPaid
      />
    </Layout>,
  );
});

cashRoutes.post("/:id/edit", manage, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const id = c.req.param("id");
  const v = parseForm(await c.req.parseBody({ all: true }));
  try {
    await submit(v, user.id, (items, tx, eventRef) =>
      updateOpenEntry(
        id,
        {
          bookingDate: v.bookingDate,
          description: v.description,
          receiptRef: v.receiptRef,
          eventRef,
          items,
        },
        { userId: user.id },
        tx,
      ),
    );
  } catch (e) {
    const { tags, eventLabel } = await formData(v);
    return c.html(
      <Layout title={t("cash.editEntry")} user={user}>
        <PageHeader
          title={t("cash.editEntry")}
          backHref="/cash"
          returnTo={returnTo}
          actions={<FormActions formId="cash-form" cancelHref={returnTo ?? "/cash"} mobileBar />}
        />
        <EntryForm
          values={v}
          tags={tags}
          eventLabel={eventLabel}
          action={withReturnTo(`/cash/${id}/edit`, returnTo)}
          id="cash-form"
          error={errText(e)}
          lockPaid
        />
      </Layout>,
      422,
    );
  }
  setFlash(c, t("cash.flash.saved"), "success");
  return c.redirect(returnTo ?? "/cash");
});

// ── Aktionen ────────────────────────────────────────────────────────────────

// Nach Zahlen/Stornieren zurück auf die Detailseite der Buchung (die Formulare stehen dort); ein returnTo bleibt erhalten.
const back = (c: any) => withReturnTo(`/cash/${c.req.param("id")}`, returnToOf(c));

cashRoutes.post("/:id/pay", manage, async (c) => {
  const body = await c.req.parseBody();
  try {
    await payEntry(c.req.param("id"), trimmed(body, "paidDate") || null);
    setFlash(c, t("cash.flash.paid"), "success");
  } catch (e) {
    setFlash(c, errText(e), "error");
  }
  return c.redirect(back(c));
});

cashRoutes.post("/:id/cancel", requireAuth(cashPerms("cancel")), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.parseBody();
  try {
    const e = await loadEntry(id);
    // Offene Einträge zu stornieren gehört zur Buchführung (cash:manage), Stornobuchungen zu cash:cancel.
    if (e?.status === "open" && !hasCash(user.permissions, "manage")) return c.redirect("/cash");
    const r = await cancelEntry(id, { date: trimmed(body, "date") || null, userId: user.id });
    setFlash(
      c,
      t(r.kind === "cancelled" ? "cash.flash.cancelled" : "cash.flash.reversed"),
      "success",
    );
  } catch (e) {
    setFlash(c, errText(e), "error");
  }
  return c.redirect(back(c));
});

// ── Einstellungen / Eröffnung ───────────────────────────────────────────────

function settingsFrom(body: Record<string, any>): CashSettings {
  // Der Kalender liefert den Beginn des Jahres (`start`), gespeichert wird der Stichtag (Vortag); `cutoff` bleibt für Altaufrufe.
  const start = trimmed(body, "start");
  const cutoff = start ? cutoffFromStart(start) : trimmed(body, "cutoff");
  return validateSettings({
    mode: String(body.mode ?? "") as never,
    cutoff,
    basis: String(body.basis ?? "") as never,
  });
}

cashRoutes.get("/settings", read, async (c) => {
  const user = c.get("user");
  const canManage = hasCash(user.permissions, "manage");
  const settings = await loadCashSettings();
  const years = await listYears();
  return c.html(
    <Layout title={`${t("cash.settings.title")} · ${t("cash.title")}`} user={user}>
      <PageHeader
        title={
          <span class="flex items-center">
            {t("cash.settings.title")}
            <HelpLink href="/help/cash#settings" label={t("help.cash.aria.context")} />
          </span>
        }
        backHref="/cash"
        backLabel={t("cash.settings.back")}
        actions={
          canManage ? <FormActions formId="cash-settings-form" cancelHref="/cash" /> : undefined
        }
      />
      <CashSettingsForm
        settings={settings}
        back="/cash/settings"
        id="cash-settings-form"
        editable={canManage}
        bare
        year={years.at(-1)}
        next={years.length ? nextYearLabel(settings, years.at(-1)!) : undefined}
      />
    </Layout>,
  );
});

cashRoutes.post("/settings", manage, async (c) => {
  const body = await c.req.parseBody();
  const dest = safeReturnTo(body.back) ?? "/cash";
  try {
    await saveCashSettings(settingsFrom(body));
    setFlash(c, t("cash.flash.settingsSaved"), "success");
  } catch (e) {
    setFlash(c, errText(e), "error");
  }
  return c.redirect(dest);
});

// Eröffnen: Einstellungen speichern, dann Eröffnungsbuchung (Betrag ≠ 0) oder nur das erste Jahr (Betrag 0).
// Ein leeres Feld ist ein Fehler: Der Betrag wird bewusst eingegeben, auch wenn er 0 ist.
const OPEN_FIELD: Record<string, "mode" | "cutoff" | "basis" | "date" | "amount"> = {
  invalidMode: "mode",
  invalidCutoff: "cutoff",
  invalidBasis: "basis",
  invalidDate: "date",
  future: "date",
  invalidOpening: "amount",
  invalidAmount: "amount",
};
cashRoutes.post("/open", manage, async (c) => {
  const user = c.get("user");
  const body = await c.req.parseBody();
  try {
    await saveCashSettings(settingsFrom(body));
    const date = trimmed(body, "date");
    const raw = trimmed(body, "amount");
    const amount = num(raw);
    if (!raw || !Number.isFinite(amount)) throw new CashError("invalidOpening");
    if (amount === 0) await startWithZero(date);
    else await openCash(amount, date, { userId: user.id });
    setFlash(c, t("cash.flash.opened"), "success");
    return c.redirect("/cash");
  } catch (e) {
    const message = errText(e);
    if (e instanceof CashError && e.code === "alreadyStarted") {
      setFlash(c, message, "error");
      return c.redirect("/cash");
    }
    const field = e instanceof CashError ? OPEN_FIELD[e.code] : undefined;
    const values = {
      mode: String(body.mode ?? ""),
      cutoff: trimmed(body, "cutoff"),
      start: trimmed(body, "start"),
      basis: String(body.basis ?? ""),
      date: trimmed(body, "date"),
      amount: trimmed(body, "amount"),
    };
    return c.html(
      <Layout title={t("cash.title")} user={user}>
        <PageHeader title={t("cash.title")} />
        <OpenCash
          settings={await loadCashSettings()}
          canManage
          values={values}
          error={{ field, message }}
        />
      </Layout>,
      422,
    );
  }
});

// ── Tags ────────────────────────────────────────────────────────────────────

cashRoutes.post("/tags/:id", manage, async (c) => {
  const returnTo = returnToOf(c);
  const body = await c.req.parseBody();
  const id = c.req.param("id");
  const patch: Parameters<typeof updateTag>[1] = {};
  if (body.name !== undefined) patch.name = String(body.name);
  if (body.active !== undefined) patch.active = body.active === "1";
  if (body.direction !== undefined)
    patch.direction =
      body.direction === "income" || body.direction === "expense" ? body.direction : null;
  try {
    await updateTag(id, patch);
    setFlash(c, t("cash.tags.saved"), "success");
  } catch (e) {
    const error = errText(e);
    // Aus dem Bearbeiten-Formular: Fehler im Formular zeigen (422), Eingaben bleiben erhalten.
    if (body.name !== undefined)
      return renderTagForm(c, id, {
        returnTo,
        error,
        values: { name: String(body.name), direction: String(body.direction ?? "") },
      });
    setFlash(c, error, "error");
  }
  return overlayRedirect(c, withReturnTo(`/cash/tags/${id}`, returnTo));
});

cashRoutes.get("/tags/:id", read, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const returnTo = returnToOf(c);
  const x = ((await listTags()) as TagRow[]).find((r) => r.id === id);
  if (!x) return c.redirect("/cash?view=tags");
  const canManage = hasCash(user.permissions, "manage");
  const u = (await tagUsage()).get(id) ?? { income: 0, expense: 0 };
  const editable = canManage && !x.meaning;
  return c.html(
    <Layout title={x.name} user={user}>
      <PageHeader
        title={x.name}
        backHref="/cash?view=tags"
        returnTo={returnTo}
        actions={
          editable ? (
            <>
              <ActionMenu
                items={[
                  {
                    icon: x.active ? "icon-[tabler--ban]" : "icon-[tabler--check]",
                    label: x.active ? t("cash.tags.deactivate") : t("cash.tags.activate"),
                    form: "tag-toggle",
                    class: "btn-outline",
                  },
                ]}
              />
              <DetailActions
                editHref={withReturnTo(`/cash/tags/${id}/edit`, returnTo)}
                editAttrs={overlayTrigger(withReturnTo(`/cash/tags/${id}/edit`, returnTo))}
              />
            </>
          ) : undefined
        }
      />
      {editable && <Overlay id="overlay" bodyId="overlay-body" />}
      {editable && (
        <>
          <form id="tag-toggle" method="post" action={withReturnTo(`/cash/tags/${id}`, returnTo)}>
            <input type="hidden" name="active" value={x.active ? "0" : "1"} />
          </form>
        </>
      )}
      {x.meaning && (
        <div class="alert alert-info mb-4 max-w-2xl">
          <Icon name="icon-[tabler--lock]" class="h-5 w-5 shrink-0" />
          {t("cash.tags.system")} – {t("cash.tags.systemHint")}
        </div>
      )}
      <ViewGrid>
        <ViewField label={t("cash.tags.name")} value={x.name} />
        {x.direction && (
          <ViewField
            label={t("cash.tags.direction")}
            value={t(`cash.direction.${x.direction as Direction}`)}
          />
        )}
        <ViewField
          label={t("cash.tags.status")}
          value={x.active ? t("cash.tags.active") : t("cash.tags.inactive")}
        />
        <ViewField
          label={t("cash.tags.usage")}
          value={`${u.income + u.expense} (${t("cash.direction.income")}: ${u.income}, ${t("cash.direction.expense")}: ${u.expense})`}
        />
      </ViewGrid>
      {u.income + u.expense > 0 && (
        <p class="mt-4">
          <a class="link" href={`/cash?tag=${id}`}>
            {t("cash.tags.showEntries")}
          </a>
        </p>
      )}
    </Layout>,
  );
});

type TagValues = { name: string; direction: string };

function TagFields({ values }: { values: TagValues }) {
  return (
    <>
      <Field label={t("cash.tags.name")} required>
        <input type="text" name="name" value={values.name} required class="input w-full" />
      </Field>
      <Field label={t("cash.tags.direction")}>
        <select name="direction" class="select w-full">
          <option value="" selected={!values.direction}>
            {t("cash.tags.noDirection")}
          </option>
          {(["income", "expense"] as const).map((d) => (
            <option value={d} selected={values.direction === d}>
              {t(`cash.direction.${d}`)}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

// Bearbeiten-Formular für einen Tag: Overlay (htmx) oder Vollseite; mit `error` als 422.
async function renderTagForm(
  c: any,
  id: string,
  opts: { returnTo?: string; values?: TagValues; error?: string },
) {
  const x = ((await listTags()) as TagRow[]).find((r) => r.id === id);
  if (!x || x.meaning) {
    // System tags are not editable: a plain 302 would make htmx swap the whole detail page into the overlay.
    const to = withReturnTo(`/cash/tags/${id}`, opts.returnTo);
    return isOverlayRequest(c) ? overlayRedirect(c, to) : c.redirect(to);
  }
  const values = opts.values ?? { name: x.name, direction: x.direction ?? "" };
  const action = withReturnTo(`/cash/tags/${id}`, opts.returnTo);
  const status = opts.error ? 422 : 200;
  if (isOverlayRequest(c))
    return c.html(
      <OverlayContent
        size="compact"
        title={t("cash.tags.rename")}
        error={opts.error}
        formProps={{ method: "post", action, "hx-post": action, "hx-swap": "none" }}
        actions={
          <>
            <OverlayCancel />
            <button type="submit" class="btn btn-primary">
              {t("common.save")}
            </button>
          </>
        }
      >
        <TagFields values={values} />
      </OverlayContent>,
      status,
    );
  return c.html(
    <Layout title={t("cash.tags.rename")} user={c.get("user")}>
      <PageHeader
        title={x.name}
        backHref="/cash?view=tags"
        returnTo={opts.returnTo}
        actions={<FormActions formId="tag-form" cancelHref={action} />}
      />
      {opts.error && (
        <div class="alert alert-error max-w-md mb-4" role="alert">
          {opts.error}
        </div>
      )}
      <form id="tag-form" method="post" action={action} class="max-w-md">
        <TagFields values={values} />
      </form>
    </Layout>,
    status,
  );
}

cashRoutes.get("/tags/:id/edit", manage, (c) =>
  renderTagForm(c, c.req.param("id"), { returnTo: returnToOf(c) }),
);

const MONTH_ABBR = [
  "JAN",
  "FEB",
  "MÄR",
  "APR",
  "MAI",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OKT",
  "NOV",
  "DEZ",
];
const period = (r: { from: string | null; to: string | null }) =>
  !r.from && !r.to
    ? ""
    : r.from && r.to && r.from !== r.to
      ? `${formatDate(r.from)} – ${formatDate(r.to)}`
      : formatDate((r.from ?? r.to)!);

function EventsView({
  rows,
  search,
  status,
}: {
  rows: CashEventRow[];
  search: string;
  status: "" | "upcoming" | "past";
}) {
  if (!rows.length) return <p class="text-center opacity-50 py-8">{t("cash.events.empty")}</p>;
  const today = todayStr();
  const isPast = (r: CashEventRow) => (r.to ?? r.from ?? "9999") < today;
  const needle = search.toLowerCase();
  const shown = rows.filter(
    (r) =>
      r.name.toLowerCase().includes(needle) && (status === "" || (status === "past") === isPast(r)),
  );
  // Anstehende aufsteigend (nächste zuerst), Vergangene wie geliefert absteigend.
  const upcoming = shown.filter((r) => !isPast(r)).reverse();
  const past = shown.filter(isPast);
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${eur(Math.abs(v))}`;
  const multiYear = new Set(past.map((r) => (r.to ?? r.from ?? "").slice(0, 4))).size > 1;
  const groups = [
    { key: "upcoming", rows: upcoming, border: true },
    { key: "past", rows: past, border: false },
  ].filter((g) => g.rows.length);
  return (
    <>
      <PageSearch
        label={t("cash.view.events")}
        value={search}
        hidden={[["view", "events"], ...(status ? [["status", status] as [string, string]] : [])]}
      />
      <FilterDialog
        navbar
        id="cash-events-filter-dialog"
        hidden={[["view", "events"], ...(search ? [["search", search] as [string, string]] : [])]}
        labels={navFilterLabels()}
        sections={[
          {
            type: "select",
            param: "status",
            title: t("cash.events.status.label"),
            allLabel: t("cash.events.status.all"),
            selected: status ? [status] : [],
            options: (["upcoming", "past"] as const).map((v) => ({
              value: v,
              label: t(`cash.events.status.${v}`),
            })),
          },
        ]}
      />
      {!groups.length && <p class="text-center opacity-50 py-8">{t("cash.events.noMatch")}</p>}
      {groups.map((g) => (
        <Group
          past={g.key === "past"}
          open={status === "past" || !upcoming.length}
          title={
            g.key === "upcoming" ? t("cash.events.group.upcoming") : t("cash.events.group.past")
          }
          count={g.rows.length}
          total={g.key === "past" ? g.rows.reduce((a, r) => a + r.result, 0) : undefined}
        >
          <div
            class={
              g.key === "past"
                ? "overflow-x-auto md:rounded-box md:border md:border-base-content/10 md:bg-base-200/60"
                : "overflow-x-auto"
            }
          >
            <table class="table table-cards w-full">
              <thead>
                <tr>
                  <th class="w-20"></th>
                  <th>{t("cash.events.name")}</th>
                  <th class="text-right">{t("cash.events.open")}</th>
                  <th class="text-right" title={t("cash.events.resultHint")}>
                    {t("cash.events.result")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r, i) => {
                  const year = (r.to ?? r.from ?? "").slice(0, 4);
                  const prevYear = i
                    ? (g.rows[i - 1].to ?? g.rows[i - 1].from ?? "").slice(0, 4)
                    : "";
                  const yearRows = g.rows.filter(
                    (x) => (x.to ?? x.from ?? "").slice(0, 4) === year,
                  );
                  const yearTotal = yearRows.reduce((a, x) => a + x.result, 0);
                  const showYear = g.key === "past" && multiYear && year !== prevYear;
                  const running =
                    !!(r.from ?? r.to) && (r.from ?? r.to)! <= today && (r.to ?? r.from)! >= today;
                  const start = r.from ?? r.to;
                  const past = g.key === "past";
                  const bar = running
                    ? { tr: "max-md:border-l-primary!", td: "md:border-l-primary" }
                    : past && r.openCount > 0
                      ? { tr: "max-md:border-l-warning!", td: "md:border-l-warning" }
                      : { tr: "", td: "md:border-l-transparent" };
                  return (
                    <>
                      {showYear && (
                        <tr>
                          <td
                            colspan={4}
                            class="py-1 text-xs font-semibold tracking-wider opacity-60"
                          >
                            {year || "—"}{" "}
                            <span class="font-normal">
                              ·{" "}
                              {yearTotal === 0
                                ? t("cash.events.yearSummary", { count: yearRows.length })
                                : t("cash.events.yearSummaryResult", {
                                    count: yearRows.length,
                                    result: signed(yearTotal),
                                  })}
                            </span>
                          </td>
                        </tr>
                      )}
                      <tr
                        class={`cursor-pointer hover max-md:border-l-4! ${bar.tr}`}
                        onclick={rowClick(`/cash/events/${r.id}`, true)}
                      >
                        <td class={`w-20 md:border-l-4 ${bar.td}`}>
                          <div
                            class={`rounded-box w-14 py-1 flex flex-col items-center leading-tight ${past || !start ? "bg-base-300" : "bg-primary text-primary-content"}`}
                          >
                            {start ? (
                              <>
                                <span class="text-xs uppercase">
                                  {MONTH_ABBR[Number(start.slice(5, 7)) - 1]}
                                </span>
                                <span class="text-xl font-bold">{Number(start.slice(8, 10))}</span>
                                {r.to && r.to !== start && (
                                  <span class="text-[10px]">
                                    {t("cash.events.until", { day: Number(r.to.slice(8, 10)) })}
                                  </span>
                                )}
                              </>
                            ) : (
                              <Icon
                                name="icon-[tabler--calendar-off]"
                                class="h-6 w-6 my-2 opacity-60"
                              />
                            )}
                          </div>
                        </td>
                        <td>
                          <a
                            href={`/cash/events/${r.id}`}
                            data-return
                            class="link link-hover font-medium"
                          >
                            {r.name}
                          </a>
                          {running && (
                            <span class="badge badge-sm badge-primary badge-outline ml-2">
                              {t("cash.events.running")}
                            </span>
                          )}
                          {r.eventId && (
                            <span
                              class="badge badge-sm badge-ghost ml-2"
                              title={t("cash.events.linked")}
                            >
                              <Icon name="icon-[tabler--calendar-event]" class="h-3 w-3" />
                              {t("cash.events.linkedBadge")}
                            </span>
                          )}
                          <div class="text-xs opacity-60" data-empty={period(r) ? undefined : ""}>
                            {period(r)}
                          </div>
                        </td>
                        <td
                          data-label={t("cash.events.open")}
                          class="text-right"
                          data-empty={r.openCount ? undefined : ""}
                        >
                          {r.openCount > 0 ? (
                            <span class="badge badge-sm badge-warning whitespace-nowrap">
                              {t("cash.events.openBadge", {
                                count: r.openCount,
                                amount: eur(r.openAmount),
                              })}
                            </span>
                          ) : (
                            <span class="opacity-40">–</span>
                          )}
                        </td>
                        <td
                          data-label={t("cash.events.result")}
                          class="text-right whitespace-nowrap tabular-nums"
                        >
                          {r.entries > r.openCount ? (
                            <span
                              class={`font-semibold ${r.result > 0 ? "text-success" : r.result < 0 ? "text-error" : ""}`}
                            >
                              {signed(r.result)}
                            </span>
                          ) : (
                            <span class="opacity-40 font-normal">–</span>
                          )}
                        </td>
                      </tr>
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Group>
      ))}
    </>
  );
}

function Group({
  past,
  open,
  title,
  count,
  total,
  children,
}: {
  past: boolean;
  open: boolean;
  title: string;
  count: number;
  total?: number;
  children?: unknown;
}) {
  if (!past)
    return (
      <section class="mb-6">
        <h2 class="text-lg font-semibold mb-2">
          {title} <span class="badge badge-sm badge-ghost">{count}</span>
        </h2>
        {children}
      </section>
    );
  const sum =
    total === undefined || total === 0 ? "" : `${total > 0 ? "+" : "−"}${eur(Math.abs(total))}`;
  return (
    <details class="mb-6" open={open}>
      <summary class="cursor-pointer mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide opacity-70">
        <Icon name="icon-[tabler--history]" class="h-4 w-4" />
        {title} <span class="badge badge-sm badge-ghost">{count}</span>
        {sum && (
          <span class="normal-case tracking-normal font-normal ml-1">
            · {t("cash.events.result")}{" "}
            <span class={`font-semibold ${total! > 0 ? "text-success" : "text-error"}`}>{sum}</span>
          </span>
        )}
      </summary>
      {children}
    </details>
  );
}

function EventFields({ x }: { x?: Pick<CashEventRow, "name" | "from" | "to"> }) {
  return (
    <>
      <Field label={t("cash.events.name")} required hint={t("cash.events.nameHint")}>
        <input
          type="text"
          name="name"
          value={x?.name ?? ""}
          required
          maxlength={200}
          autofocus={!x?.name}
          class="input w-full"
        />
      </Field>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("cash.events.from")}>
          <input type="date" name="from" value={x?.from ?? ""} class="input w-full" />
        </Field>
        <Field label={t("cash.events.to")}>
          <input
            type="date"
            name="to"
            value={x?.to ?? ""}
            min={x?.from ?? undefined}
            class="input w-full"
          />
        </Field>
      </div>
      <p class="text-xs opacity-70">{t("cash.events.periodHint")}</p>
    </>
  );
}

const findEvent = async (id: string) => (await listCashEvents()).find((r) => r.id === id);

type EventValues = Pick<CashEventRow, "name" | "from" | "to">;
const eventValuesOf = (b: Record<string, unknown>): EventValues => ({
  name: trimmed(b, "name") ?? "",
  from: trimmed(b, "from") ?? null,
  to: trimmed(b, "to") ?? null,
});

// Formular für neue/bestehende Kassenevents: Overlay (htmx) oder Vollseite; mit `error` als 422.
async function renderEventForm(
  c: any,
  opts: { id?: string; returnTo?: string; values?: EventValues; error?: string } = {},
) {
  const { id, returnTo } = opts;
  let values = opts.values;
  let name: string | undefined;
  if (id) {
    const x = await findEvent(id);
    if (!x || x.eventId) {
      // Same as for tags: no full page inside the overlay.
      const to = withReturnTo(`/cash/events/${id}`, returnTo);
      return isOverlayRequest(c) ? overlayRedirect(c, to) : c.redirect(to);
    }
    values ??= x;
    name = x.name;
  }
  const title = t(id ? "cash.events.edit" : "cash.events.new");
  const action = id ? withReturnTo(`/cash/events/${id}`, returnTo) : "/cash/events";
  const cancelHref = id ? action : "/cash?view=events";
  const status = opts.error ? 422 : 200;
  if (isOverlayRequest(c))
    return c.html(
      <OverlayContent
        size="compact"
        title={title}
        error={opts.error}
        formProps={{ method: "post", action, "hx-post": action, "hx-swap": "none" }}
        actions={
          <>
            <OverlayCancel />
            <button type="submit" class="btn btn-primary">
              {t("common.save")}
            </button>
          </>
        }
      >
        <EventFields x={values} />
      </OverlayContent>,
      status,
    );
  return c.html(
    <Layout title={id ? t("common.edit") : title} user={c.get("user")}>
      <PageHeader
        title={title}
        subtitle={name}
        backHref="/cash?view=events"
        returnTo={returnTo}
        actions={<FormActions formId="event-form" cancelHref={cancelHref} />}
      />
      {opts.error && (
        <div class="alert alert-error max-w-2xl mb-4" role="alert">
          {opts.error}
        </div>
      )}
      <form id="event-form" method="post" action={action} class="max-w-2xl">
        <Section title={t("cash.events.formSection")} collapsible={false}>
          <div class="flex flex-col gap-4">
            <EventFields x={values} />
          </div>
        </Section>
      </form>
    </Layout>,
    status,
  );
}

cashRoutes.get("/events/new", manage, (c) => renderEventForm(c));

cashRoutes.get("/events/:id", read, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const returnTo = returnToOf(c);
  const x = await findEvent(id);
  if (!x) return c.redirect("/cash?view=events");
  const editable = hasCash(user.permissions, "manage") && !x.eventId;
  const remove = editable && x.entries === 0 && (
    <form
      id="event-delete"
      method="post"
      action={withReturnTo(`/cash/events/${id}/delete`, returnTo)}
      onsubmit={`return confirm(${JSON.stringify(t("cash.events.confirmDelete"))})`}
    >
      <HeaderAction
        icon="icon-[tabler--trash]"
        label={t("common.delete")}
        form="event-delete"
        class="btn-outline btn-error"
      />
    </form>
  );
  const [sum, { rows: bookings }] = await Promise.all([
    cashEventSummary(id),
    listEntries({ cashEventIds: [id], openFirst: true }, 1, 20),
  ]);
  const more = x.entries - bookings.length;
  const today = todayStr();
  const running = !!(x.from ?? x.to) && (x.from ?? x.to)! <= today && (x.to ?? x.from)! >= today;
  return c.html(
    <Layout title={x.name} user={user}>
      <PageHeader
        title={
          <>
            {x.name}
            {running && (
              <span class="badge badge-primary badge-outline align-middle ml-2">
                {t("cash.events.running")}
              </span>
            )}
          </>
        }
        backHref="/cash?view=events"
        returnTo={returnTo}
        subtitle={
          <>
            {period(x)}
            {x.eventId && (
              <>
                {period(x) && " · "}
                <a
                  class="link"
                  data-return
                  href={`/events/${x.eventId}`}
                  title={t("cash.events.linked")}
                >
                  {t("cash.events.openEvent")}
                </a>
              </>
            )}
          </>
        }
        actions={
          <>
            {remove}
            {editable && (
              <HeaderAction
                icon="icon-[tabler--pencil]"
                label={t("common.edit")}
                href={withReturnTo(`/cash/events/${id}/edit`, returnTo)}
                attrs={overlayTrigger(withReturnTo(`/cash/events/${id}/edit`, returnTo))}
                class="btn-outline"
              />
            )}
            {hasCash(user.permissions, "manage") && (
              <HeaderAction
                variant="primary"
                icon="icon-[tabler--plus]"
                label={t("cash.newEntry")}
                href={`/cash/new?event=${id}`}
                class="btn-primary"
              />
            )}
          </>
        }
      />
      {editable && <Overlay id="overlay" bodyId="overlay-body" />}
      {sum.any && (
        <>
          <StatGrid id="cash-event-stats" cols={4} class="!mb-3">
            <StatCard
              label={t("cash.event.income")}
              value={eur(sum.income)}
              tone={sum.income > 0 ? "text-success" : undefined}
            />
            <StatCard
              label={t("cash.event.expense")}
              value={eur(sum.expense)}
              tone={sum.expense > 0 ? "text-error" : undefined}
            />
            <StatCard
              label={t("cash.event.result")}
              value={eur(sum.result)}
              tone={sum.result < 0 ? "text-error" : sum.result > 0 ? "text-success" : undefined}
              accent={`border-t-4 ${sum.result < 0 ? "border-error" : sum.result > 0 ? "border-success" : "border-base-300"}`}
            />
            <StatCard
              label={t("cash.event.expected")}
              value={eur(sum.expected)}
              tone={sum.expected ? "text-warning" : undefined}
              {...(x.openCount > 0
                ? {
                    href: buildListUrl("/cash", { status: "open", event: [id] }),
                    link: "filter" as const,
                  }
                : {})}
            >
              {x.openCount > 0 && (
                <div class="stat-desc">{t("cash.events.entriesCount", { count: x.openCount })}</div>
              )}
            </StatCard>
          </StatGrid>
          {sum.income + sum.expense > 0 &&
            (() => {
              const pct = Math.round((sum.income / (sum.income + sum.expense)) * 100);
              return (
                <div
                  class="mb-6"
                  role="img"
                  aria-label={`${t("cash.events.shareIncome", { pct })}, ${t("cash.events.shareExpense", { pct: 100 - pct })}`}
                >
                  <div class="flex h-2 rounded-full overflow-hidden bg-base-300">
                    <div class="bg-success" style={`width:${pct}%`} />
                    <div class="bg-error/70 flex-1" />
                  </div>
                  <div class="flex justify-between text-xs opacity-60 mt-1">
                    <span>{t("cash.events.shareIncome", { pct })}</span>
                    <span>{t("cash.events.shareExpense", { pct: 100 - pct })}</span>
                  </div>
                </div>
              );
            })()}
        </>
      )}
      {bookings.length > 0 && (
        <section class="mb-6">
          <div class="flex items-baseline justify-between mb-2">
            <h2 class="text-lg font-semibold">
              {t("cash.events.entries")} <span class="badge badge-sm badge-ghost">{x.entries}</span>
            </h2>
            {more > 0 && (
              <a class="link text-sm" href={`/cash?event=${id}`}>
                {t("cash.events.showAll")} →
              </a>
            )}
          </div>
          <div class="overflow-x-auto">
            <table class="table table-zebra table-cards w-full">
              <thead>
                <tr>
                  <th>{t("cash.table.date")}</th>
                  <th>{t("cash.table.description")}</th>
                  <th class="text-right">{t("cash.table.amount")}</th>
                  <th>{t("cash.table.status")}</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((r) => (
                  <tr
                    key={r.id}
                    class="cursor-pointer hover"
                    onclick={rowClick(`/cash/${r.id}`, true)}
                  >
                    <td data-label={t("cash.table.date")} class="whitespace-nowrap">
                      {formatDate(r.paidDate ?? r.bookingDate)}
                    </td>
                    <td>
                      <a href={`/cash/${r.id}`} data-return class="link link-hover">
                        {r.description ?? "—"}
                      </a>
                    </td>
                    <td
                      data-label={t("cash.table.amount")}
                      class="text-right whitespace-nowrap tabular-nums"
                    >
                      <span class={amountTone(r.total, r.status)}>{signedEur(r.total)}</span>
                    </td>
                    <td
                      data-label={t("cash.table.status")}
                      data-empty={r.status === "booked" ? "" : undefined}
                    >
                      {r.status !== "booked" && (
                        <span
                          class={`badge badge-sm ${r.status === "open" ? "badge-warning" : "badge-ghost"}`}
                        >
                          {t(`cash.status.${r.status}`)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </Layout>,
  );
});

cashRoutes.get("/events/:id/edit", manage, (c) =>
  renderEventForm(c, { id: c.req.param("id"), returnTo: returnToOf(c) }),
);

cashRoutes.post("/events", manage, async (c) => {
  const b = await c.req.parseBody();
  const values = eventValuesOf(b);
  try {
    await createCashEvent({ name: values.name, from: values.from, to: values.to });
  } catch (e) {
    return renderEventForm(c, { values, error: errText(e) });
  }
  setFlash(c, t("cash.events.saved"), "success");
  return overlayRedirect(c, "/cash?view=events");
});

cashRoutes.post("/events/:id", manage, async (c) => {
  const b = await c.req.parseBody();
  const id = c.req.param("id");
  const returnTo = returnToOf(c);
  const values = eventValuesOf(b);
  try {
    await updateCashEvent(id, { name: values.name, from: values.from, to: values.to });
  } catch (e) {
    return renderEventForm(c, { id, returnTo, values, error: errText(e) });
  }
  setFlash(c, t("cash.events.saved"), "success");
  return overlayRedirect(c, withReturnTo(`/cash/events/${id}`, returnTo));
});

cashRoutes.post("/events/:id/delete", manage, async (c) => {
  try {
    await deleteCashEvent(c.req.param("id"));
    setFlash(c, t("cash.events.deleted"), "success");
  } catch (e) {
    setFlash(c, errText(e), "error");
  }
  return c.redirect("/cash?view=events");
});

function TagsView({
  tags,
  usage,
}: {
  tags: TagRow[];
  usage: Awaited<ReturnType<typeof tagUsage>>;
}) {
  if (!tags.length) return <p class="text-center opacity-50 py-8">{t("cash.tags.empty")}</p>;
  return (
    <div class="overflow-x-auto">
      <table class="table table-zebra table-cards w-full">
        <thead>
          <tr>
            <th>{t("cash.tags.name")}</th>
            <th>{t("cash.tags.direction")}</th>
            <th class="text-right">{t("cash.tags.usage")}</th>
            <th>{t("cash.tags.status")}</th>
          </tr>
        </thead>
        <tbody>
          {[...tags]
            .sort((a, b) => Number(b.active) - Number(a.active))
            .map((x) => {
              const u = usage.get(x.id) ?? { income: 0, expense: 0 };
              return (
                <tr
                  class={`cursor-pointer hover ${x.active ? "" : "opacity-60"}`}
                  onclick={rowClick(`/cash/tags/${x.id}`, true)}
                >
                  <td class="whitespace-nowrap">
                    {x.meaning && (
                      <span class="mr-1 inline-block align-middle" title={t("cash.tags.system")}>
                        <Icon name="icon-[tabler--lock]" class="h-4 w-4" />
                      </span>
                    )}
                    <a href={`/cash/tags/${x.id}`} data-return class="link link-hover">
                      {x.name}
                    </a>
                  </td>
                  <td
                    data-label={t("cash.tags.direction")}
                    data-empty={x.direction ? undefined : ""}
                  >
                    {x.direction && (
                      <span class="badge badge-ghost badge-sm">
                        {t(`cash.direction.${x.direction as Direction}`)}
                      </span>
                    )}
                  </td>
                  <td
                    data-label={t("cash.tags.usage")}
                    class="text-right tabular-nums"
                    title={`${t("cash.direction.income")}: ${u.income} · ${t("cash.direction.expense")}: ${u.expense}`}
                  >
                    {u.income + u.expense || "–"}
                  </td>
                  <td data-label={t("cash.tags.status")}>
                    <span class="inline-flex items-center gap-2">
                      <span
                        class={`status ${x.active ? "status-success" : "status-neutral"}`}
                        aria-hidden="true"
                      />
                      {x.active ? t("cash.tags.active") : t("cash.tags.inactive")}
                    </span>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}

// ── Liste ───────────────────────────────────────────────────────────────────

function ReportView({
  rep,
  full,
  by,
  prevLabel,
  org,
}: {
  rep: YearReport;
  full: boolean;
  by?: string;
  prevLabel?: string;
  org: Record<string, string>;
}) {
  const y = rep.year;
  const row = (label: string, v: number | string, bold = false, cls = "") => (
    <tr class={`${bold ? "font-bold" : ""} ${cls}`}>
      <td>{label}</td>
      <td class="text-right whitespace-nowrap">{typeof v === "number" ? eur(v) : v}</td>
    </tr>
  );
  const openDate = formatDate(y.endDate < todayStr() ? y.endDate : todayStr());
  const openRow = (dir: "income" | "expense", o: { count: number; total: number }) =>
    o.count > 0 &&
    row(
      t(`cash.report.open.${y.basis as "paid" | "booked"}.${dir}`, { date: openDate }),
      `${o.count} · ${eur(o.total)}`,
      false,
      "rpt-open",
    );
  const addr = [
    [org.orgStreet, org.orgHouseNumber].filter(Boolean).join(" "),
    [org.orgZip, org.orgCity].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(" · ");
  const tax = [
    org.taxExemptionDate &&
      `${t("admin.orgConfig.field.taxExemptionDate")}: ${formatDate(org.taxExemptionDate)}`,
    org.taxOffice && `${t("admin.orgConfig.field.taxOffice")}: ${org.taxOffice}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div class="print-page max-w-4xl tabular-nums">
      <div class="print-only rpt-org">
        <strong>{org.orgName}</strong>
        {addr && <span>{addr}</span>}
      </div>
      <section class="mb-6">
        <h2 class="text-xl font-semibold mb-1" style="font-family: var(--font-heading)">
          {t("cash.view.report")} {y.label}
          {!rep.closed && ` (${t("cash.report.provisional")})`}
        </h2>
        <p class="rpt-meta flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span class="badge badge-ghost">
            {t("cash.report.period")}: {formatDate(y.startDate)} – {formatDate(y.endDate)}
          </span>
          <span class="opacity-70 no-print">
            {t(`cash.report.basis.${y.basis as "paid" | "booked"}`)}
          </span>
        </p>
        {rep.closed && y.closedAt && (
          <p class="text-sm opacity-70 mt-1">
            {t("cash.report.closedInfo", { date: formatDate(cashDate(y.closedAt)), by: by ?? "–" })}
          </p>
        )}
        <p class="print-only text-sm">
          {t("cash.report.printed")} {formatDate(todayStr())}
        </p>
      </section>
      <table class="table w-full mb-6">
        <tbody>
          {row(t("cash.report.start"), rep.start)}
          {rep.opening !== 0 && row(t("cash.report.opening"), rep.opening)}
          {row(t("cash.report.income"), rep.income)}
          {row(t("cash.report.expense"), rep.expense === 0 ? 0 : -rep.expense)}
          {row(
            t("cash.report.result"),
            rep.result,
            true,
            "rpt-sub border-t border-base-content/40",
          )}
          {rep.deposits !== 0 && row(t("cash.report.deposits"), rep.deposits)}
          {rep.corrections !== null &&
            row(
              `${t("cash.report.corrections")}${prevLabel ? ` (${prevLabel})` : ""}`,
              rep.corrections,
            )}
          {row(
            t("cash.report.end"),
            rep.end,
            true,
            "rpt-total border-t-2 border-base-content/60 text-lg",
          )}
        </tbody>
      </table>
      {(rep.open.income.count > 0 || rep.open.expense.count > 0) && (
        <>
          <h3 class="font-semibold mb-1 rpt-h">
            {t(`cash.report.memo.${y.basis as "paid" | "booked"}`)}
          </h3>
          <table class="table w-full mb-6">
            <tbody>
              {openRow("income", rep.open.income)}
              {openRow("expense", rep.open.expense)}
            </tbody>
          </table>
        </>
      )}
      <p class="print-only text-xs mb-6">
        {t(`cash.report.basis.${y.basis as "paid" | "booked"}`)}
      </p>
      {(rep.lines.length > 0 || rep.other) && (
        <>
          <h3 class="font-semibold mb-1 rpt-h">{t("cash.report.byTag")}</h3>
          <table class="table w-full mb-1">
            <thead>
              <tr>
                <th>{t("cash.tags.name")}</th>
                <th class="text-right">{t("cash.report.income")}</th>
                <th class="text-right">{t("cash.report.expense")}</th>
              </tr>
            </thead>
            <tbody>
              {rep.lines.map((l) => (
                <tr>
                  <td>{l.name}</td>
                  <td class="text-right whitespace-nowrap">{l.income ? eur(l.income) : "–"}</td>
                  <td class="text-right whitespace-nowrap">{l.expense ? eur(l.expense) : "–"}</td>
                </tr>
              ))}
              {rep.other && (
                <tr class="italic">
                  <td>
                    {t("cash.report.other")} (
                    <a class="link" href={`/cash?tag=none&from=${y.startDate}&to=${y.endDate}`}>
                      {t("cash.report.otherCount", { count: String(rep.other.count) })}
                    </a>
                    )
                  </td>
                  <td class="text-right whitespace-nowrap">
                    {rep.other.income ? eur(rep.other.income) : "–"}
                  </td>
                  <td class="text-right whitespace-nowrap">
                    {rep.other.expense ? eur(rep.other.expense) : "–"}
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr class="font-bold border-t border-base-content/40">
                <td>{t("cash.report.sum")}</td>
                <td class="text-right whitespace-nowrap">{eur(rep.income)}</td>
                <td class="text-right whitespace-nowrap">{eur(rep.expense)}</td>
              </tr>
            </tfoot>
          </table>
          <p class="text-xs opacity-60 mb-6">{t("cash.report.byTagHint")}</p>
        </>
      )}
      {full && rep.entries.length > 0 && (
        <>
          <h3 class="font-semibold mb-1 rpt-h">{t("cash.report.entries")}</h3>
          <table class="table w-full mb-6">
            <thead>
              <tr>
                <th>{t("cash.table.date")}</th>
                <th>{t("cash.table.description")}</th>
                <th>{t("cash.table.tags")}</th>
                <th class="text-right">{t("cash.table.amount")}</th>
              </tr>
            </thead>
            <tbody>
              {rep.entries.map((e) => (
                <tr>
                  <td class="whitespace-nowrap">{formatDate(e.date)}</td>
                  <td>
                    {e.description ?? "—"}
                    {e.receiptRef && <span class="text-xs opacity-60 ml-2">{e.receiptRef}</span>}
                    {e.donationId && (
                      <span class="text-xs opacity-60 ml-2">{t("cash.report.donation")}</span>
                    )}
                    {e.lendingLoanId && (
                      <span class="text-xs opacity-60 ml-2">{t("cash.report.lending")}</span>
                    )}
                    {e.carriedFrom && (
                      <div class="text-xs opacity-60">
                        {t("cash.report.carriedFrom", { label: e.carriedFrom })}
                      </div>
                    )}
                    {e.correctionOf && (
                      <div class="text-xs opacity-60">
                        {t("cash.report.correctionOf", { label: e.correctionOf })}
                      </div>
                    )}
                  </td>
                  <td>{e.tags.join(", ")}</td>
                  <td class="text-right whitespace-nowrap">{signedEur(e.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {tax && <p class="print-only text-xs rpt-tax">{tax}</p>}
      <div class="print-only print-sign">
        <div>{t("cash.report.signCashier")}</div>
        <div>{t("cash.report.signAuditors")}</div>
      </div>
    </div>
  );
}

function OpenCash({
  settings,
  canManage,
  values,
  error,
}: {
  settings: CashSettings;
  canManage: boolean;
  values?: OpenValues;
  error?: OpenError;
}) {
  if (!canManage) return <p class="text-center opacity-50 py-8">{t("cash.error.noYear")}</p>;
  return <OpenCashWizard settings={settings} values={values} error={error} />;
}

cashRoutes.get("/", report, async (c) => {
  const user = c.get("user");
  const perms = user.permissions;
  const canManage = hasCash(perms, "manage");
  const q = c.req.query();
  const settings = await loadCashSettings();
  const years = await listYears();
  const canRead = hasCash(perms, "read");
  // Nur Berichtsrecht: allein der Jahresabschluss. Ansicht "report" erst ab Schritt 8, Tags ab Schritt 6.
  const view = !canRead
    ? "report"
    : q.view === "tags"
      ? "tags"
      : q.view === "events"
        ? "events"
        : q.view === "report"
          ? "report"
          : "entries";
  const tagsView = view === "tags";
  const eventsView = view === "events";
  const reportView = view === "report";

  const views: TitleSwitchItem[] = [
    {
      active: view === "entries",
      href: "/cash",
      label: t("cash.view.entries"),
      icon: "icon-[tabler--cash-register]",
    },
    {
      active: reportView,
      href: "/cash?view=report",
      label: t("cash.view.report"),
      icon: "icon-[tabler--report-money]",
    },
    {
      active: tagsView,
      href: "/cash?view=tags",
      label: t("cash.view.tags"),
      icon: "icon-[tabler--tags]",
    },
    {
      active: eventsView,
      href: "/cash?view=events",
      label: t("cash.view.events"),
      icon: "icon-[tabler--calendar-dollar]",
    },
  ];
  const helpAnchor = reportView ? "report" : tagsView || eventsView ? "entries" : "flow";
  const helpLink = (anchor: string) => (
    <HelpLink href={`/help/cash#${anchor}`} label={t("help.cash.aria.context")} />
  );
  const title = (
    <span class="flex items-center [&_details]:min-w-0">
      <TitleSwitch items={canRead ? views : views.slice(1, 2)} />
      {helpLink(helpAnchor)}
    </span>
  );
  const headerActions = (
    <>
      {canManage && years.length > 0 && (
        <HeaderAction
          icon="icon-[tabler--adjustments-horizontal]"
          label={t("cash.settingsAction")}
          class="btn-outline"
          href="/cash/settings"
        />
      )}
      {canManage && years.length > 0 && !tagsView && (
        <HeaderAction
          variant="primary"
          icon="icon-[tabler--plus]"
          label={eventsView ? t("cash.events.new") : t("cash.newEntry")}
          href={eventsView ? "/cash/events/new" : "/cash/new"}
          attrs={eventsView ? overlayTrigger("/cash/events/new") : undefined}
          class="btn-primary"
        />
      )}
    </>
  );

  if (reportView && years.length) {
    const cur = await currentYear();
    const yid = years.find((y) => y.id === q.year)?.id ?? cur!.id;
    const rep = await yearReport(yid);
    const full = canRead && q.detail === "1";
    const org = await loadOrgConfig();
    const last = rep.closed ? (await yearLog(yid)).find((l) => l.action === "close") : undefined;
    const by = last?.by
      ? (await db.select({ name: users.name }).from(users).where(eq(users.id, last.by)))[0]?.name
      : undefined;
    const carry =
      hasCash(perms, "manage") && !rep.closed ? await carryPreview(yid) : { count: 0, total: 0 };
    const prev = years.filter((y) => y.endDate < rep.year.startDate).at(-1);
    return c.html(
      <Layout title={`${t("cash.view.report")} · ${t("cash.title")}`} user={user}>
        <PageHeader
          title={canRead ? title : t("cash.view.report")}
          actions={
            <>
              <ActionMenu
                items={[
                  hasCash(perms, "reopen") &&
                    rep.closed && {
                      icon: "icon-[tabler--lock-open]",
                      label: t("cash.report.reopen"),
                      class: "btn-outline",
                      onclick: "document.getElementById('cash-reopen').showModal()",
                    },
                  canRead && {
                    icon: "icon-[tabler--download]",
                    label: t("cash.report.csv"),
                    class: "btn-outline",
                    onclick: `var f=document.createElement('iframe');f.hidden=true;f.src='/cash/report.csv?year=${yid}';document.body.appendChild(f);setTimeout(function(){f.remove()},60000)`,
                  },
                  canManage &&
                    !rep.closed && {
                      icon: "icon-[tabler--printer]",
                      label: t("cash.report.print"),
                      class: "btn-outline",
                      onclick: "window.print()",
                    },
                  canManage && {
                    icon: "icon-[tabler--adjustments-horizontal]",
                    label: t("cash.settingsAction"),
                    class: "btn-outline",
                    href: "/cash/settings",
                  },
                ]}
                hideLabel="@max-[1090px]:hidden"
              />
              {!(canManage && !rep.closed) && (
                <HeaderAction
                  variant="primary"
                  class="btn-primary"
                  icon="icon-[tabler--printer]"
                  label={t("cash.report.print")}
                  onclick="window.print()"
                />
              )}
              {canManage && !rep.closed && (
                <HeaderAction
                  variant="primary"
                  icon="icon-[tabler--lock]"
                  label={t("cash.report.close")}
                  class="btn-primary"
                  onclick="document.getElementById('cash-close').showModal()"
                />
              )}
            </>
          }
        />
        <div class="no-print bg-base-200 rounded-box p-3 mb-4 mt-3">
          <form method="get" class="flex flex-wrap items-end gap-3">
            <input type="hidden" name="view" value="report" />
            <Field label={t("cash.report.year")} class="w-full sm:w-48">
              <select name="year" class="select w-full" onchange="this.form.submit()">
                {[...years].reverse().map((y) => (
                  <option value={y.id} selected={y.id === yid}>
                    {y.label}
                    {y.closedAt ? "" : ` (${t("cash.report.provisional")})`}
                  </option>
                ))}
              </select>
            </Field>
            {canRead && (
              <label
                class="flex h-10 w-full cursor-pointer items-center gap-2 pointer-coarse:h-11 sm:ml-auto sm:w-auto"
                title={t("cash.report.detailHint")}
              >
                <input
                  type="checkbox"
                  name="detail"
                  value="1"
                  class="toggle toggle-primary"
                  checked={full}
                  hx-get={`?view=report&year=${yid}`}
                  hx-target="#report-body"
                  hx-select="#report-body"
                  hx-swap="outerHTML"
                  hx-push-url="true"
                />
                <span>{t("cash.report.showEntries")}</span>
              </label>
            )}
          </form>
        </div>
        {!rep.closed && (
          <div class="alert alert-info mb-4 no-print">{t("cash.report.bannerProvisional")}</div>
        )}
        <div id="report-body">
          <ReportView rep={rep} full={full} by={by} prevLabel={prev?.label} org={org} />
        </div>
        {canManage && !rep.closed && (
          <ConfirmDialog
            id="cash-close"
            action={`/cash/year/${yid}/close`}
            title={t("cash.report.closeTitle")}
            body={t("cash.report.closeBody")}
            confirmLabel={t("cash.report.close")}
          >
            {carry.count > 0 && (
              <label class="label cursor-pointer justify-start gap-2 whitespace-normal">
                <input
                  type="checkbox"
                  name="carry"
                  value="1"
                  class="checkbox checkbox-sm"
                  required
                />
                {t("cash.report.carryBody", {
                  count: carry.count,
                  total: carry.total.toFixed(2).replace(".", ","),
                })}
              </label>
            )}
          </ConfirmDialog>
        )}
        {rep.closed && hasCash(perms, "reopen") && (
          <ConfirmDialog
            id="cash-reopen"
            action={`/cash/year/${yid}/reopen`}
            title={t("cash.report.reopenTitle")}
            confirmLabel={t("cash.report.reopen")}
          >
            <Field label={t("cash.report.reason")} required>
              <input
                type="text"
                name="reason"
                required
                class="input w-full"
                placeholder={t("cash.report.reason")}
              />
            </Field>
          </ConfirmDialog>
        )}
      </Layout>,
    );
  }

  if (!years.length) {
    return c.html(
      <Layout title={t("cash.title")} user={user}>
        <PageHeader title={t("cash.title")} />
        <OpenCash settings={settings} canManage={canManage} />
      </Layout>,
    );
  }

  if (eventsView) {
    return c.html(
      <Layout title={`${t("cash.view.events")} · ${t("cash.title")}`} user={user}>
        <PageHeader title={title} actions={headerActions} />
        {canManage && <Overlay id="overlay" bodyId="overlay-body" />}
        <EventsView
          rows={await listCashEvents()}
          search={(q.search ?? "").trim()}
          status={q.status === "upcoming" || q.status === "past" ? q.status : ""}
        />
      </Layout>,
    );
  }

  if (tagsView) {
    return c.html(
      <Layout title={`${t("cash.view.tags")} · ${t("cash.title")}`} user={user}>
        <PageHeader title={title} actions={headerActions} />
        <TagsView tags={(await listTags()) as TagRow[]} usage={await tagUsage()} />
      </Layout>,
    );
  }

  // Filter
  const today = todayStr();
  const fyPresets: RangePreset[] = [...years].reverse().map((y, i) => ({
    id: `fy-${y.id}`,
    key: "filter.quick.all",
    label: t("cash.filter.fiscalYear", { label: y.label }),
    group: i < 3 ? ("fy" as const) : ("fyOld" as const),
    shortText: y.label,
    start: y.startDate,
    end: y.endDate,
  }));
  const range = parseRange(
    { ...q, start: q.from, end: q.to },
    today,
    "past",
    { start: "", end: "" },
    undefined,
    true,
    fyPresets,
  );
  const baseRange = parseRange(
    {},
    today,
    "past",
    { start: "", end: "" },
    undefined,
    true,
    fyPresets,
  );
  const multi = (k: string) => c.req.queries(k) ?? [];
  const status = multi("status").filter((v): v is (typeof STATUSES)[number] =>
    (STATUSES as readonly string[]).includes(v),
  );
  const direction = multi("direction").filter(
    (v): v is Direction => v === "income" || v === "expense",
  );
  const tagIds = multi("tag"),
    eventIds = multi("event");
  const { page: reqPage, pageSize } = parsePagination(q);
  const filter = {
    from: range.start || undefined,
    to: range.end || undefined,
    direction,
    tagIds,
    cashEventIds: eventIds,
    status,
  };
  const { rows, total } = await listEntries(filter, reqPage, pageSize);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(reqPage, totalPages);
  const pageRows = page === reqPage ? rows : (await listEntries(filter, page, pageSize)).rows;

  const cur = await currentYear();
  const [balance, res, openRec, unbooked, tags, evs] = await Promise.all([
    balanceAt(today),
    cur ? yearResult(cur.id) : null,
    openReceivablesAt(today),
    canManage ? countUnbookedDonations() : 0,
    listTags() as Promise<TagRow[]>,
    listCashEvents(),
  ]);
  const state = {
    pageSize: q.pageSize ? pageSize : undefined,
    direction,
    tag: tagIds,
    event: eventIds,
    status,
    from: range.start,
    to: range.end,
  };
  const stateNoRange = { ...state, from: undefined, to: undefined };
  const presets = rangePresets(today, "past", undefined, true, fyPresets);
  const daysOpen = (d: string) =>
    Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / 86400000));
  // Kachel ist genau dann hervorgehoben, wenn die Liste auf "offen" + diese Richtung gefiltert ist (ohne Tag/Ereignis/Zeitraum).
  const openTile = (dir: Direction, o: { count: number; total: number }) =>
    o.count > 0 && (
      <StatCard
        label={t(dir === "income" ? "cash.stats.openIncome" : "cash.stats.openExpense")}
        value={o.count}
        tone="text-warning"
        href={buildListUrl("/cash", { status: "open", direction: [dir] })}
        link="filter"
        {...(tileSelected(dir) ? { selected: true, href: "/cash" } : {})}
      >
        <div class="stat-desc text-sm">{eur(o.total)}</div>
      </StatCard>
    );
  const tileSelected = (dir: string) =>
    status.length === 1 &&
    status[0] === "open" &&
    direction.length === 1 &&
    direction[0] === dir &&
    tagIds.length === 0 &&
    eventIds.length === 0 &&
    range.start === baseRange.start &&
    range.end === baseRange.end;

  return c.html(
    <Layout title={t("cash.title")} user={user}>
      <PageHeader title={title} actions={headerActions} />
      <StatsBar
        storageKey="cash_statsVisible"
        summary={
          <>
            <SummaryBadge tone="badge-soft">
              {eur(balance)} {t("cash.stats.balance")}
            </SummaryBadge>
            {openRec.income.count > 0 && (
              <SummaryBadge tone="badge-warning" tier={1}>
                {openRec.income.count} {t("cash.stats.openIncome")}
              </SummaryBadge>
            )}
            {openRec.expense.count > 0 && (
              <SummaryBadge tone="badge-warning" tier={1}>
                {openRec.expense.count} {t("cash.stats.openExpense")}
              </SummaryBadge>
            )}
            {canManage && unbooked > 0 && (
              <SummaryBadge tone="badge-warning" tier={3}>
                {unbooked} {t("cash.stats.unbooked")}
              </SummaryBadge>
            )}
          </>
        }
      >
        <StatGrid
          id="cash-stats"
          cols={
            2 +
            (openRec.income.count > 0 ? 1 : 0) +
            (openRec.expense.count > 0 ? 1 : 0) +
            (canManage ? 1 : 0)
          }
        >
          <StatCard
            label={t("cash.stats.balance")}
            value={eur(balance)}
            tone={balance < 0 ? "text-error" : balance > 0 ? "text-success" : undefined}
          >
            {(openRec.income.count > 0 || openRec.expense.count > 0) && (
              <div class="stat-desc whitespace-normal">
                {t("cash.stats.afterOpen", {
                  amount: eur(balance + openRec.income.total - openRec.expense.total).replace(
                    /\s/g,
                    "\u00a0",
                  ),
                })}
              </div>
            )}
          </StatCard>
          <StatCard
            label={t("cash.stats.result", { label: cur?.label ?? "" })}
            value={res ? eur(res.result) : "–"}
            tone={res && res.result < 0 ? "text-error" : undefined}
          />
          {openTile("income", openRec.income)}
          {openTile("expense", openRec.expense)}
          {canManage && (
            <StatCard
              label={t("cash.stats.unbooked")}
              value={unbooked}
              tone={unbooked ? "text-warning" : undefined}
              href="/donations"
              link="view"
            />
          )}
        </StatGrid>
      </StatsBar>

      <FilterDialog
        navbar
        id="cash-filter-dialog"
        hidden={q.pageSize ? [["pageSize", String(pageSize)]] : []}
        labels={{ ...navFilterLabels(), quick: t("cash.filter.quick") }}
        quick={[
          { label: t("cash.filter.quick.open"), values: { status: ["open"], direction: [] } },
          {
            label: t("cash.filter.quick.openIncome"),
            values: { status: ["open"], direction: ["income"] },
          },
          {
            label: t("cash.filter.quick.openExpense"),
            values: { status: ["open"], direction: ["expense"] },
          },
          ...(cur
            ? [{ label: t("cash.filter.quick.currentYear"), values: { range: [`fy-${cur.id}`] } }]
            : []),
        ]}
        sections={[
          {
            type: "chips",
            param: "status",
            title: t("cash.filter.status"),
            selected: status,
            options: STATUSES.map((s) => ({
              value: s,
              label: t(`cash.status.${s}`),
              tone: s === "open" ? "btn-warning" : undefined,
            })),
          },
          {
            type: "chips",
            param: "direction",
            title: t("cash.filter.direction"),
            selected: direction,
            options: [
              {
                value: "income",
                label: t("cash.direction.income"),
                icon: "icon-[tabler--arrow-down-left]" as const,
                color: "var(--color-success)",
              },
              {
                value: "expense",
                label: t("cash.direction.expense"),
                icon: "icon-[tabler--arrow-up-right]" as const,
                color: "var(--color-error)",
              },
            ],
          },
          {
            type: "custom",
            param: "range",
            title: t("filter.quick.label"),
            selected:
              range.mode === "default" || (range.mode === "preset" && range.id === "all")
                ? []
                : ["1"],
            node: (
              <>
                <QuickRangeFilter
                  presets={presets}
                  range={range}
                  base={baseRange}
                  dir="past"
                  action="/cash"
                  names={{ start: "from", end: "to" }}
                  bare
                  href={(p) => buildListUrl("/cash", stateNoRange, p)}
                />
              </>
            ),
          },
          {
            type: "list",
            param: "tag",
            title: t("cash.filter.tag"),
            compact: true,
            selected: tagIds,
            options: [
              { value: NO_TAG, label: t("cash.report.other") },
              ...tags
                .filter((x) => x.meaning !== "opening" && x.meaning !== "deposit")
                .map((x) => ({ value: x.id, label: x.name, dim: !x.active })),
            ],
          },
          {
            type: "list",
            param: "event",
            title: t("cash.filter.event"),
            compact: true,
            selected: eventIds,
            options: evs.map((e) => ({ value: e.id, label: e.name, group: e.from?.slice(0, 4) })),
          },
        ]}
      />

      {pageRows.length === 0 ? (
        <p class="text-center opacity-50 py-8">{t("cash.table.empty")}</p>
      ) : (
        <div class="overflow-x-auto">
          <table class="table table-zebra table-cards w-full">
            <thead>
              <tr>
                <th>{t("cash.table.date")}</th>
                <th>{t("cash.table.description")}</th>
                <th>{t("cash.table.tags")}</th>
                <th class="text-right">{t("cash.table.amount")}</th>
                <th>{t("cash.table.status")}</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r) => {
                const tagNames = [...new Set(r.items.flatMap((i) => i.tags))];
                return (
                  <tr
                    key={r.id}
                    class="cursor-pointer hover"
                    onclick={rowClick(`/cash/${r.id}`, true)}
                  >
                    <td data-label={t("cash.table.date")} class="whitespace-nowrap">
                      {formatDate(r.paidDate ?? r.bookingDate)}
                      {r.originalBookingDate && (
                        <div class="text-xs opacity-60">{formatDate(r.originalBookingDate)}</div>
                      )}
                    </td>
                    <td>
                      <a href={`/cash/${r.id}`} data-return class="link link-hover">
                        {r.description ?? "—"}
                      </a>
                      {r.receiptRef && <span class="text-xs opacity-60 ml-2">{r.receiptRef}</span>}
                    </td>
                    <td
                      data-label={t("cash.table.tags")}
                      data-empty={!tagNames.length || undefined}
                    >
                      <div class="flex flex-wrap gap-1">
                        {tagNames.map((n) => (
                          <span class="badge badge-ghost badge-sm">{n}</span>
                        ))}
                      </div>
                    </td>
                    <td
                      data-label={t("cash.table.amount")}
                      class="text-right whitespace-nowrap tabular-nums"
                    >
                      <span class={amountTone(r.total, r.status)}>{signedEur(r.total)}</span>
                    </td>
                    <td data-label={t("cash.table.status")}>
                      <span
                        class={`badge badge-sm ${r.status === "open" ? "badge-warning" : "badge-ghost"}`}
                      >
                        {r.reversesEntryId
                          ? t("cash.table.correction")
                          : t(`cash.status.${r.status}`)}
                      </span>
                      {r.status === "open" && (
                        <div class="text-xs opacity-60">
                          {t("cash.table.openSince", { days: daysOpen(r.bookingDate) })}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        countLabel={t("cash.table.countLabel", { count: total })}
        page={page}
        totalPages={totalPages}
        pageUrl={(p) => buildListUrl("/cash", state, { page: p })}
        pageSize={pageSize}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        pageSizeStorageKey="cash_pageSize"
      />
    </Layout>,
  );
});

// ── Abschluss, CSV ──────────────────────────────────────────────────────────

cashRoutes.post("/year/:id/close", manage, async (c) => {
  const body = await c.req.parseBody();
  const id = c.req.param("id");
  try {
    await closeYear(id, { userId: c.get("user").id, carryOpen: body.carry === "1" });
    setFlash(c, t("cash.flash.closed"), "success");
  } catch (e) {
    setFlash(c, errText(e), "error");
  }
  return c.redirect(`/cash?view=report&year=${encodeURIComponent(id)}`);
});

cashRoutes.post("/year/:id/reopen", requireAuth("cash:reopen"), async (c) => {
  const body = await c.req.parseBody();
  const id = c.req.param("id");
  try {
    await reopenYear(id, trimmed(body, "reason"), c.get("user").id);
    setFlash(c, t("cash.flash.reopened"), "success");
  } catch (e) {
    setFlash(c, errText(e), "error");
  }
  return c.redirect(`/cash?view=report&year=${encodeURIComponent(id)}`);
});

cashRoutes.get("/report.csv", read, async (c) => {
  const years = await listYears();
  const y = years.find((x) => x.id === c.req.query("year"));
  if (!y) return c.notFound();
  const rep = await yearReport(y.id);
  const head = [
    t("cash.csv.date"),
    t("cash.csv.amount"),
    t("cash.csv.description"),
    t("cash.csv.receipt"),
    t("cash.csv.tags"),
    t("cash.csv.status"),
    t("cash.csv.note"),
  ];
  // Eine Zeile je Position mit Vorzeichen (Einnahme +, Ausgabe −); Buchungsangaben stehen in jeder Zeile.
  const lines = rep.entries.flatMap((e) =>
    e.items.map((i) => [
      e.date,
      i.amount.toFixed(2).replace(".", ","),
      [e.description, i.description].filter(Boolean).join(" – "),
      e.receiptRef ?? "",
      i.tags.join(", "),
      t(`cash.status.${e.status as "open"}`),
      e.carriedFrom
        ? t("cash.report.carriedFrom", { label: e.carriedFrom })
        : e.correctionOf
          ? t("cash.report.correctionOf", { label: e.correctionOf })
          : "",
    ]),
  );
  const body =
    "\uFEFF" + [head, ...lines].map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";
  c.header("Content-Type", "text/csv; charset=utf-8");
  c.header(
    "Content-Disposition",
    `attachment; filename="kasse_${y.label.replace(/\s+/g, "_")}.csv"`,
  );
  return c.body(body);
});

// ── Spenden ─────────────────────────────────────────────────────────────────

cashRoutes.post("/donation/:id", manage, async (c) => {
  const id = c.req.param("id");
  const body = await c.req.parseBody();
  try {
    await bookDonation(id, trimmed(body, "paidDate"), c.get("user").id);
    setFlash(c, t("cash.flash.donationBooked"), "success");
  } catch (e) {
    setFlash(c, errText(e), "error");
  }
  return c.redirect(`/donations/${id}`);
});

// ── Detailseite ─────────────────────────────────────────────────────────────

cashRoutes.get("/:id", read, async (c) => {
  if (!isUuid(c.req.param("id"))) return c.notFound();
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const e = await loadEntry(c.req.param("id"));
  if (!e) return c.redirect(returnTo ?? "/cash");
  const canManage = hasCash(user.permissions, "manage");
  const canCancel = hasCash(user.permissions, "cancel");
  const [tags, [reversal], [original], [ev], [creator], [canceller]] = await Promise.all([
    listTags(),
    db.select().from(cashEntries).where(eq(cashEntries.reversesEntryId, e.id)),
    e.reversesEntryId
      ? db.select().from(cashEntries).where(eq(cashEntries.id, e.reversesEntryId))
      : [],
    e.cashEventId ? listCashEvents().then((l) => l.filter((x) => x.id === e.cashEventId)) : [],
    e.createdBy ? db.select({ name: users.name }).from(users).where(eq(users.id, e.createdBy)) : [],
    e.cancelledBy
      ? db.select({ name: users.name }).from(users).where(eq(users.id, e.cancelledBy))
      : [],
  ]);
  const tagName = new Map(tags.map((x) => [x.id, x.name]));
  const struck = e.status === "reversed" || e.status === "cancelled";
  const row = (label: string, v: unknown) =>
    v ? (
      <>
        <dt class="opacity-60">{label}</dt>
        <dd>{v}</dd>
      </>
    ) : null;
  const today = todayStr();
  const title = e.description?.trim() || t("cash.detail.title");
  return c.html(
    <Layout title={title} user={user}>
      <PageHeader
        title={title}
        backHref="/cash"
        returnTo={returnTo}
        subtitle={
          <span class={`badge badge-sm ${e.status === "open" ? "badge-warning" : "badge-ghost"}`}>
            {e.reversesEntryId ? t("cash.table.correction") : t(`cash.status.${e.status}`)}
          </span>
        }
        actions={
          <>
            {canManage && e.status === "open" && (
              <>
                <form method="post" action={withReturnTo(`/cash/${e.id}/pay`, returnTo)}>
                  <RowAction
                    icon="icon-[tabler--check]"
                    label={t("cash.action.pay")}
                    type="submit"
                  />
                </form>
                <RowAction
                  icon="icon-[tabler--pencil]"
                  label={t("cash.action.edit")}
                  href={withReturnTo(`/cash/${e.id}/edit`, returnTo)}
                />
                <form
                  method="post"
                  action={withReturnTo(`/cash/${e.id}/cancel`, returnTo)}
                  onsubmit={`return confirm(${JSON.stringify(t("cash.action.confirmCancelOpen"))})`}
                >
                  <RowAction
                    icon="icon-[tabler--x]"
                    label={t("cash.action.cancel")}
                    class="btn-outline btn-error"
                    type="submit"
                  />
                </form>
              </>
            )}
            {canCancel && e.status === "booked" && !e.reversesEntryId && (
              <RowAction
                icon="icon-[tabler--arrow-back-up]"
                label={t("cash.action.cancel")}
                class="btn-outline btn-error"
                onclick="document.getElementById('cash-cancel').showModal()"
              />
            )}
          </>
        }
      />
      {reversal && (
        <div role="alert" class="alert alert-warning mb-4">
          {t("cash.detail.reversedBy", { date: formatDate(reversal.bookingDate) })}{" "}
          <a class="link" href={withReturnTo(`/cash/${reversal.id}`, returnTo)}>
            {t("cash.detail.open")}
          </a>
        </div>
      )}
      {original && (
        <div role="alert" class="alert alert-info mb-4">
          {t("cash.detail.correctionOf", { date: formatDate(original.bookingDate) })}{" "}
          <a class="link" href={withReturnTo(`/cash/${original.id}`, returnTo)}>
            {t("cash.detail.open")}
          </a>
        </div>
      )}
      {e.status === "cancelled" && (
        <div role="alert" class="alert alert-warning mb-4">
          {t("cash.detail.cancelled", {
            date: e.cancelledAt ? formatDate(cashDate(e.cancelledAt)) : "—",
            user: canceller?.name ?? "—",
          })}
        </div>
      )}
      <div class="card bg-base-100 border border-base-300 mb-4">
        <div class="card-body">
          <dl class="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
            {row(t("cash.detail.bookingDate"), formatDate(e.bookingDate))}
            {row(t("cash.detail.paidDate"), e.paidDate && formatDate(e.paidDate))}
            {row(
              t("cash.detail.originalDate"),
              e.originalBookingDate && formatDate(e.originalBookingDate),
            )}
            {row(t("cash.form.receiptRef"), e.receiptRef)}
            {row(
              t("cash.form.event"),
              ev && (
                <a class="link" href={`/cash?event=${ev.id}`}>
                  {ev.name}
                </a>
              ),
            )}
            {row(
              t("cash.detail.donation"),
              e.donationId && (
                <a class="link" data-return href={`/donations/${e.donationId}`}>
                  {t("cash.detail.open")}
                </a>
              ),
            )}
            {row(
              t("cash.detail.createdBy"),
              `${creator?.name ?? "—"}, ${formatDate(cashDate(e.createdAt))}`,
            )}
          </dl>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class={`table w-full ${struck ? "opacity-60" : ""}`}>
          <thead>
            <tr>
              <th>#</th>
              <th>{t("cash.table.description")}</th>
              <th>{t("cash.table.tags")}</th>
              <th class="text-right">{t("cash.table.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {e.items.map((i, n) => (
              <tr>
                <td>{n + 1}</td>
                <td>{i.description ?? "—"}</td>
                <td>
                  <div class="flex flex-wrap gap-1">
                    {i.tagIds.map((id) => (
                      <span class="badge badge-ghost badge-sm">{tagName.get(id) ?? id}</span>
                    ))}
                  </div>
                </td>
                <td
                  class={`text-right tabular-nums whitespace-nowrap ${amountTone(i.amount, e.status)}`}
                >
                  {signedEur(i.amount)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr class="font-semibold">
              <td colspan={3}>{t("cash.form.total")}</td>
              <td
                class={`text-right tabular-nums whitespace-nowrap ${amountTone(e.total, e.status)}`}
              >
                {signedEur(e.total)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {canCancel && e.status === "booked" && !e.reversesEntryId && (
        <ConfirmDialog
          id="cash-cancel"
          action={withReturnTo(`/cash/${e.id}/cancel`, returnTo)}
          title={t("cash.cancel.title")}
          body={t("cash.cancel.body")}
          confirmLabel={t("cash.action.cancel")}
          tone="error"
        >
          <Field label={t("cash.cancel.date")} required>
            <input
              type="date"
              name="date"
              value={today}
              min={e.paidDate ?? undefined}
              max={today}
              class="input w-full"
            />
          </Field>
        </ConfirmDialog>
      )}
    </Layout>,
  );
});
