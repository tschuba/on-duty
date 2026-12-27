import { Field } from "./field.js";
import { t } from "../i18n/index.js";
import { Icon } from "./icon.js";
import {
  REL_UNITS,
  formatRange,
  formatRangeCore,
  rangeLabels,
  relLabel,
  refLabel,
  presetText,
  todayStr,
  type ParsedRange,
  type RangePreset,
} from "../lib/quick-range.js";

const UNIT_KEY = {
  D: "filter.quick.unit.D",
  W: "filter.quick.unit.W",
  M: "filter.quick.unit.M",
  Y: "filter.quick.unit.Y",
} as const;
const DIR_KEY = {
  past: "filter.quick.dir.past",
  future: "filter.quick.dir.future",
  both: "filter.quick.dir.both",
} as const;

// Gemeinsamer "Anzeigen"-Button: unter sm nur Icon (full: immer mit Label, z. B. im Popup).
export function ApplyButton({ full = false }: { full?: boolean }) {
  return (
    <button
      type="submit"
      class={`btn ${full ? "btn-primary" : ""}`}
      aria-label={t("common.show")}
      title={t("common.show")}
    >
      {!full && <Icon name="icon-[tabler--check]" class="w-5 h-5 sm:hidden" />}
      <span class={full ? "" : "hidden sm:inline"}>{t("common.show")}</span>
    </button>
  );
}

// Zeitraum-Filter: Presets (Links, wenden sofort an), "Relativ" und "Benutzerdefiniert" (Felder + Anzeigen).
// Die Komponente rendert das GET-Formular; `hidden` trägt Sortierung/Filter der Seite. `href(params)` baut Preset-Links
// (ohne Datums-/Range-Parameter der Seite). `names` = Datumsparameter (start/end bzw. from/to).
export function QuickRangeFilter({
  presets,
  range,
  dir,
  action,
  hidden = [],
  names = { start: "start", end: "end" },
  bare = false,
  href,
  cutoff = false,
  note,
  base,
}: {
  presets: RangePreset[];
  range: ParsedRange;
  base?: ParsedRange; // Seiten-Standard; „Zurücksetzen“ im Dialog (bare) stellt ihn im Feld wieder her
  dir: "future" | "past";
  action: string;
  hidden?: [string, string][];
  names?: { start: string; end: string };
  note?: string; // Hinweis unter den Presets und im Editor
  cutoff?: boolean; // page has an anniversary cutoff: offer ceremony years
  bare?: boolean; // true: kein eigenes <form>, Felder landen im umgebenden Formular der Seite
  href: (params: Record<string, string>) => string;
}) {
  // IDs aus der Ziel-URL ableiten, damit mehrere Filter auf einer Seite nicht kollidieren.
  const uid = "qrf-" + action.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
  const id = `${uid}-popover`;
  const rel = range.rel ?? { n: 3, unit: "M" as const, dir };
  const label =
    range.mode === "preset"
      ? presetText(presets.find((p) => p.id === range.id)!)
      : range.mode === "rel"
        ? relLabel(rel.n, rel.unit, rel.dir, rel.ceremony) +
          (rel.ref
            ? ` ${t("filter.quick.ref").toLowerCase()} ${refLabel(rel.ref, todayStr())}`
            : "")
        : range.mode === "custom"
          ? t("filter.quick.custom")
          : t("filter.quick.label");
  // The default range is shown too; an unbounded one (no start/end) reads "Alle".
  const dateText =
    formatRange(range.start, range.end, todayStr()) ||
    (range.id === "all" ? "" : t("filter.quick.all"));
  // Standard und benutzerdefiniert: im Feld nur der Zeitraum (die Beschriftung steht in der Abschnittsüberschrift bzw. im Popover).
  const showLabel = (range.mode !== "default" && range.mode !== "custom") || !dateText;
  const baseLabel = !base
    ? ""
    : base.mode === "preset"
      ? presetText(presets.find((p) => p.id === base.id)!)
      : t("filter.quick.label");
  const baseDate = !base
    ? ""
    : formatRange(base.start, base.end, todayStr()) ||
      (base.mode === "preset" && base.id === "all" ? "" : t("filter.quick.all"));
  const showRel = range.mode === "rel",
    showCustom = range.mode === "custom";
  const item =
    "flex w-full items-center gap-2 px-2 py-1 min-h-11 rounded hover:bg-base-200 text-left";
  const mark = (on: boolean) => <span class="w-4 shrink-0">{on ? "✓" : ""}</span>;
  const on = (b: boolean) => (b ? " font-semibold text-primary" : "");
  const Wrap = bare ? "div" : "form";
  const eid = `${uid}-editor`;
  const toggle = (d: "past" | "future") => (
    <label class="flex items-center gap-2 min-h-11 cursor-pointer">
      <input
        type="checkbox"
        class="toggle toggle-primary"
        data-qrf-dir={d}
        checked={rel.dir === d || rel.dir === "both"}
        disabled={!showRel}
      />
      <span>{t(DIR_KEY[d])}</span>
    </label>
  );
  return (
    <Wrap
      {...(bare ? {} : { method: "get", action })}
      id={uid}
      class={bare ? "contents" : "flex flex-wrap gap-2 items-center"}
    >
      {hidden.map(([k, v]) => (
        <input type="hidden" name={k} value={v} />
      ))}
      <input
        type="hidden"
        name="range"
        value={range.mode === "custom" ? "custom" : range.mode === "preset" ? range.id : "rel"}
        disabled={!showRel && !showCustom && range.mode !== "preset"}
      />
      <input type="hidden" name="rel" value={`P${rel.n}${rel.unit}`} disabled={!showRel} />
      <input type="hidden" name="dir" value={rel.dir} disabled={!showRel} />
      {cutoff && (
        <input type="hidden" name="yr" value="ceremony" disabled={!showRel || !rel.ceremony} />
      )}
      <div class={bare ? "block" : "inline-block"}>
        <button
          type="button"
          class={`input m-0 h-11 py-0 w-full ${bare ? "" : "sm:w-72"} justify-between gap-2 font-normal leading-tight cursor-pointer`}
          popovertarget={id}
        >
          <Icon name="icon-[tabler--calendar]" class="w-4 h-4 opacity-60 shrink-0" />
          <span class="flex flex-col items-start grow min-w-0 text-left">
            <span
              data-qrf-label
              class={`font-semibold text-sm truncate max-w-full${showLabel ? "" : " hidden"}`}
            >
              {label}
            </span>
            <span
              data-qrf-date
              class={`${showLabel ? "text-[11px] leading-none opacity-70" : "text-sm"} truncate max-w-full${dateText ? "" : " hidden"}`}
            >
              {dateText}
            </span>
          </span>
          <span aria-hidden="true">▾</span>
        </button>
        <div
          id={id}
          popover="auto"
          class={`qrf-popup qrf-editor bg-base-100 border border-base-300 rounded-box shadow-lg ${presets.some((p) => p.group) ? "w-[22rem]" : "w-56"} p-2 m-0`}
        >
          <span
            data-arrow
            class="absolute -top-[7px] size-3 rotate-45 border-t border-l border-base-300 bg-base-100 max-sm:hidden"
            aria-hidden="true"
          />
          <ul class="space-y-0.5 overflow-y-auto" data-qrf-list>
            {presets.flatMap((p, i) => {
              const link = (q: RangePreset, cls: string) =>
                bare ? (
                  // Im Filterdialog nur Feld setzen; gesendet wird mit „Anwenden“.
                  <button
                    type="button"
                    data-qrf-preset={q.id}
                    data-qrf-text={presetText(q)}
                    data-qrf-pdate={formatRange(q.start, q.end, todayStr())}
                    class={`${cls} text-left`}
                  >
                    {q.shortText ??
                      (q.short ? (
                        t(q.short)
                      ) : (
                        <>
                          {mark(range.mode === "preset" && q.id === range.id)}
                          {presetText(q)}
                        </>
                      ))}
                  </button>
                ) : (
                  <a
                    href={href({
                      range: q.id,
                      rel: "",
                      dir: "",
                      ref: "",
                      start: "",
                      end: "",
                      from: "",
                      to: "",
                    })}
                    title={formatRange(q.start, q.end, todayStr())}
                    class={cls}
                  >
                    {q.shortText ??
                      (q.short ? (
                        t(q.short)
                      ) : (
                        <>
                          {mark(range.mode === "preset" && q.id === range.id)}
                          {presetText(q)}
                        </>
                      ))}
                  </a>
                );
              if (p.group === "fyOld") {
                // ältere Geschäftsjahre: Auswahlfeld statt Buttons
                if (presets[i - 1]?.group === "fyOld") return [];
                const old = presets.filter((q) => q.group === "fyOld");
                return [
                  <li key="fyOld" class="flex items-center gap-2 px-2 py-1 min-h-11">
                    {mark(false)}
                    <span class="w-[6.5rem] shrink-0">{t("filter.quick.older")}</span>
                    <select
                      class="select select-sm min-w-0 flex-1"
                      aria-label={t("filter.quick.older")}
                      data-qrf-older={bare ? "" : undefined}
                      onchange={bare ? undefined : "if(this.value)location.href=this.value"}
                    >
                      <option value="">–</option>
                      {old.map((q) => (
                        <option
                          value={
                            bare
                              ? q.id
                              : href({
                                  range: q.id,
                                  rel: "",
                                  dir: "",
                                  ref: "",
                                  start: "",
                                  end: "",
                                  from: "",
                                  to: "",
                                })
                          }
                          selected={range.mode === "preset" && q.id === range.id}
                        >
                          {presetText(q)}
                        </option>
                      ))}
                    </select>
                    {bare &&
                      old.map((q) => (
                        <button
                          type="button"
                          hidden
                          data-qrf-preset={q.id}
                          data-qrf-text={presetText(q)}
                          data-qrf-pdate={formatRange(q.start, q.end, todayStr())}
                        />
                      ))}
                  </li>,
                ];
              }
              if (!p.group)
                return [
                  <li key={p.id}>
                    {link(p, `${item}${on(range.mode === "preset" && p.id === range.id)}`)}
                  </li>,
                ];
              if (presets[i - 1]?.group === p.group) return [];
              const row = presets.filter((q) => q.group === p.group);
              return [
                <li key={p.group} class="flex items-center gap-2 px-2 py-1 min-h-11">
                  {mark(false)}
                  <span class={`${p.group === "fy" ? "w-[6.5rem]" : "w-[4.5rem]"} shrink-0`}>
                    {t(
                      p.group === "this"
                        ? "filter.quick.this"
                        : p.group === "next"
                          ? "filter.quick.next"
                          : "filter.quick.fiscal",
                    )}
                  </span>
                  <span class="join shrink-0">
                    {row.map((q) =>
                      link(
                        q,
                        `btn btn-sm join-item ${range.mode === "preset" && q.id === range.id ? "btn-outline btn-primary" : "btn-outline btn-neutral"}`,
                      ),
                    )}
                  </span>
                </li>,
              ];
            })}
            <li>
              <button
                type="button"
                data-qrf-mode="rel"
                data-qrf-text={t("filter.quick.relative")}
                class={`${item}${on(showRel)}`}
              >
                {mark(showRel)}
                {t("filter.quick.relative")}
                <span class="ml-auto opacity-60" aria-hidden="true">
                  ›
                </span>
              </button>
            </li>
            <li>
              <button
                type="button"
                data-qrf-mode="custom"
                data-qrf-text={t("filter.quick.custom")}
                class={`${item}${on(showCustom)}`}
              >
                {mark(showCustom)}
                {t("filter.quick.custom")}
                <span class="ml-auto opacity-60" aria-hidden="true">
                  ›
                </span>
              </button>
            </li>
          </ul>
          {note && <p class="text-xs opacity-70 pl-8 pr-2 py-2">{note}</p>}
        </div>
      </div>
      {/* Editor: Popup am Button (Desktop), Bottom-Sheet (< sm) */}
      <div
        id={eid}
        popover="auto"
        class="qrf-popup qrf-editor bg-base-100 border border-base-300 rounded-box shadow-lg p-4 m-0 w-80 max-w-full"
      >
        <span
          data-arrow
          class="absolute -top-[7px] size-3 rotate-45 border-t border-l border-base-300 bg-base-100 max-sm:hidden"
          aria-hidden="true"
        />
        <h3 class="font-bold mb-3" data-qrf-title>
          {showCustom ? t("filter.quick.custom") : t("filter.quick.relative")}
        </h3>
        <div data-qrf-fields="rel" class={`space-y-3${showRel ? "" : " hidden"}`}>
          <div role="group" class="flex flex-wrap gap-x-4" aria-label={t("filter.quick.direction")}>
            {toggle("past")}
            {toggle("future")}
          </div>
          <div class="flex gap-2">
            <Field label={t("filter.quick.amount")} class="w-28">
              <input
                type="number"
                inputmode="numeric"
                id={`${uid}-n`}
                data-qrf-n
                min="1"
                max="999"
                value={rel.n}
                class="input w-full min-h-11 text-base"
                placeholder={t("filter.quick.amount")}
                disabled={!showRel}
              />
            </Field>
            <Field label={t("filter.quick.unit")} class="flex-1">
              <select
                id={`${uid}-unit`}
                data-qrf-unit
                class="select w-full min-h-11 text-base"
                disabled={!showRel}
              >
                {REL_UNITS.flatMap((u) =>
                  u === "Y" && cutoff
                    ? [
                        <option value="Y" selected={u === rel.unit && !rel.ceremony}>
                          {t("filter.quick.unit.Ycal")}
                        </option>,
                        <option value="YC" selected={u === rel.unit && !!rel.ceremony}>
                          {t("filter.quick.unit.YC")}
                        </option>,
                      ]
                    : [
                        <option value={u} selected={u === rel.unit}>
                          {t(UNIT_KEY[u])}
                        </option>,
                      ],
                )}
              </select>
            </Field>
          </div>
          <p class="text-xs opacity-70">{t("filter.quick.relHint")}</p>
          <div class="flex gap-2">
            <Field label={t("filter.quick.ref")} class="flex-1">
              <input
                type="date"
                name="ref"
                data-qrf-ref={todayStr()}
                value={rel.ref ?? todayStr()}
                required
                class="input w-full min-h-11 text-base"
                placeholder={t("filter.quick.ref")}
                disabled={!showRel}
              />
            </Field>
            <button
              type="button"
              data-qrf-today
              class="btn min-h-11"
              aria-label={t("filter.quick.todayBtn")}
              title={t("filter.quick.todayBtn")}
              disabled={!rel.ref}
            >
              <Icon name="icon-[tabler--arrow-back-up]" class="w-5 h-5 sm:hidden" />
              <span class="hidden sm:inline">{t("filter.quick.todayBtn")}</span>
            </button>
          </div>
        </div>
        <div data-qrf-fields="custom" class={`space-y-3${showCustom ? "" : " hidden"}`}>
          <Field label={t("filter.quick.from")}>
            <input
              type="date"
              name={names.start}
              value={range.start}
              class="input w-full min-h-11 text-base"
              placeholder={t("filter.quick.from")}
              disabled={!showCustom}
            />
          </Field>
          <Field label={t("filter.quick.to")}>
            <input
              type="date"
              name={names.end}
              value={range.end}
              class="input w-full min-h-11 text-base"
              placeholder={t("filter.quick.to")}
              disabled={!showCustom}
            />
          </Field>
        </div>
        {note && <p class="text-xs opacity-70 mt-3">{note}</p>}
        <div class="flex gap-2 justify-end mt-4 max-sm:flex-col-reverse [&>*]:max-sm:w-full [&>*]:max-sm:min-h-11">
          <button
            type="button"
            class="btn btn-ghost"
            popovertarget={eid}
            popovertargetaction="hide"
          >
            {t("common.cancel")}
          </button>
          {bare ? (
            <button type="button" class="btn btn-primary" data-qrf-ok>
              {t("common.apply")}
            </button>
          ) : (
            <ApplyButton full />
          )}
        </div>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function(){
          var f=document.getElementById('${uid}'), pop=document.getElementById('${id}'), ed=document.getElementById('${eid}');
          var formatRange=${formatRangeCore.toString()}, RL=${JSON.stringify(rangeLabels())}, TODAY=${JSON.stringify(todayStr())};
          var UNITS=${JSON.stringify({ D: [t("filter.quick.unit1.D"), t("filter.quick.unit.D")], W: [t("filter.quick.unit1.W"), t("filter.quick.unit.W")], M: [t("filter.quick.unit1.M"), t("filter.quick.unit.M")], Y: [t("filter.quick.unit1.Y"), t("filter.quick.unit.Y")], YC: [t("filter.quick.unit1.YC"), t("filter.quick.unit.YC")] })};
          var baseInit=${JSON.stringify(base ? { mode: base.mode, label: baseLabel, date: baseDate, id: base.mode === "preset" ? base.id : "" } : null)};
          var init=${JSON.stringify({ mode: range.mode, label, date: dateText, showLabel, id: range.mode === "preset" ? range.id : "" })};
          // Positioniert das Popup unter dem Button; der Zeiger zeigt auf die Button-Mitte.
          // sheet=true: unter sm als Bottom-Sheet per CSS, keine Positionierung.
          function place(p, sheet){
            if (sheet && window.innerWidth < 640) return;
            var r = f.querySelector('button[popovertarget="${id}"]').getBoundingClientRect(), m = 4;
            p.style.position = 'fixed'; p.style.inset = 'auto';
            p.style.top = (r.bottom + 8) + 'px';
            var ul = p.querySelector('[data-qrf-list]'); // Liste passt in den sichtbaren Bereich, Rest per Scrollen
            if (ul) ul.style.maxHeight = Math.max(160, (window.visualViewport ? window.visualViewport.height : window.innerHeight) - r.bottom - 8 - m - 24) + 'px';
            var left = Math.max(m, Math.min(r.left, window.innerWidth - p.offsetWidth - m));
            p.style.left = left + 'px';
            var a = p.querySelector('[data-arrow]');
            if (a) a.style.left = Math.max(8, Math.min(p.offsetWidth - 20, r.left + r.width / 2 - left - 6)) + 'px';
          }
          var btn=f.querySelector('button[popovertarget="${id}"]');
          // Desktop: offenes Popup folgt dem Button beim Scrollen/Resize (unter sm ist es ein Bottom-Sheet).
          function follow(p){ return function(){ if (p.matches(':popover-open')) place(p, true); }; }
          var fp=follow(pop), fe=follow(ed);
          ['scroll','resize'].forEach(function(ev){ window.addEventListener(ev, function(){ fp(); fe(); }, {capture:true, passive:true}); });
          if (window.visualViewport) window.visualViewport.addEventListener('resize', function(){ fp(); fe(); });
          pop.addEventListener('toggle', function(e){ if (e.newState==='open') place(pop, true); });
          ed.addEventListener('toggle', function(e){
            if (e.newState==='open') { delete ed.dataset.applied; place(ed, true); return; }
            if (!ed.dataset.applied) apply(init.mode, init.label, init.date); // Abbrechen: Ausgangszustand
          });
          function qs(s){return f.querySelector(s);}
          function apply(m,label,date){
            ['rel','custom'].forEach(function(k){
              var g=qs('[data-qrf-fields='+k+']'); g.classList.toggle('hidden',k!==m);
              g.querySelectorAll('input,select').forEach(function(i){i.disabled=k!==m;});
            });
            var r=qs('input[name=range]'); r.disabled=m!=='rel'&&m!=='custom'&&m!=='preset'; r.value=m==='preset'?init.id:m;
            qs('input[name=rel]').disabled=m!=='rel'; qs('input[name=dir]').disabled=m!=='rel';
            var only=(m==='default'||m==='custom')&&!!date;
            var l=qs('[data-qrf-label]'); l.textContent=label; l.classList.toggle('hidden',only);
            var d=qs('[data-qrf-date]'); d.textContent=date||''; d.classList.toggle('hidden',!date);
            d.classList.toggle('text-sm',only); ['text-[11px]','leading-none','opacity-70'].forEach(function(c){d.classList.toggle(c,!only);});
            // Dialog: Abweichung vom Standard melden, damit „Zurücksetzen“ erscheint.
            if(baseInit) f.dispatchEvent(new CustomEvent('fd:range',{bubbles:true,detail:m==='rel'||m==='custom'||(m==='preset'&&init.id!==baseInit.id)}));
            sync();
          }
          function sync(){
            var p=qs('[data-qrf-dir=past]'), n=qs('[data-qrf-dir=future]');
            qs('input[name=dir]').value=p.checked&&n.checked?'both':p.checked?'past':'future';
            var rf=qs('[data-qrf-ref]'); qs('[data-qrf-today]').disabled=rf.value===rf.dataset.qrfRef;
            var u=qs('[data-qrf-unit]').value;
            qs('input[name=rel]').value='P'+(parseInt(qs('[data-qrf-n]').value,10)||1)+u.charAt(0);
            var yr=qs('input[name=yr]'); if(yr) yr.disabled=u!=='YC'||qs('input[name=rel]').disabled;
          }
          f.querySelectorAll('[data-qrf-mode]').forEach(function(b){b.addEventListener('click',function(){
            var m=b.dataset.qrfMode; apply(m,b.dataset.qrfText,'');
            qs('[data-qrf-title]').textContent=b.dataset.qrfText;
            pop.hidePopover(); ed.showPopover();
          });});
          // Mind. ein Schalter aktiv: den letzten abzuschalten aktiviert den anderen.
          f.querySelectorAll('[data-qrf-dir]').forEach(function(c){c.addEventListener('change',function(){
            if(!c.checked){ var o=qs('[data-qrf-dir='+(c.dataset.qrfDir==='past'?'future':'past')+']'); if(!o.checked) o.checked=true; }
            sync();
          });});
          // Dialog (bare): Preset/„Anwenden“ im Editor setzen nur das Feld, das Formular sendet der Dialog.
          function mark(on){ return on?'✓':''; }
          f.querySelectorAll('[data-qrf-preset]').forEach(function(b){b.addEventListener('click',function(){
            init={mode:'preset',label:b.dataset.qrfText,date:b.dataset.qrfPdate,id:b.dataset.qrfPreset};
            var ol=qs('[data-qrf-older]'); if(ol) ol.value=ol.querySelector('option[value="'+b.dataset.qrfPreset+'"]')?b.dataset.qrfPreset:'';
            apply('preset',init.label,init.date);
            f.querySelectorAll('[data-qrf-preset],[data-qrf-mode]').forEach(function(x){
              var on=x===b;
              if(x.classList.contains('join-item')){x.classList.toggle('btn-primary',on);x.classList.toggle('btn-neutral',!on);}
              else{x.classList.toggle('font-semibold',on);x.classList.toggle('text-primary',on);var m=x.firstElementChild; if(m&&m.classList.contains('w-4')) m.textContent=mark(on);}
            });
            pop.hidePopover();
          });});
          // „Zurücksetzen“ des Dialogs: Feld auf den Seiten-Standard, ohne zu senden.
          if(baseInit) document.getElementById('${uid}').closest('form').addEventListener('fd:reset',function(){
            init=baseInit; apply(init.mode,init.label,init.date);
            var ol=qs('[data-qrf-older]'); if(ol) ol.value='';
            f.querySelectorAll('[data-qrf-preset],[data-qrf-mode]').forEach(function(x){
              var on=x.dataset.qrfPreset===init.id&&init.mode==='preset';
              if(x.classList.contains('join-item')){x.classList.toggle('btn-primary',on);x.classList.toggle('btn-neutral',!on);}
              else{x.classList.toggle('font-semibold',on);x.classList.toggle('text-primary',on);var m=x.firstElementChild; if(m&&m.classList.contains('w-4')) m.textContent=mark(on);}
            });
          });
          // „Ältere“-Auswahl löst den versteckten Preset-Button aus.
          var older=qs('[data-qrf-older]');
          if(older) older.addEventListener('change',function(){ var b=f.querySelector('[data-qrf-preset="'+older.value+'"]'); if(b) b.click(); });
          var ok=qs('[data-qrf-ok]');
          if(ok) ok.addEventListener('click',function(){
            var m=qs('[data-qrf-fields=custom]').classList.contains('hidden')?'rel':'custom';
            var t=qs('[data-qrf-title]').textContent;
            if(m==='rel'){ // wie relLabel() auf dem Server: "+2 Wochen", ggf. "ab 30.10."
              var dr=qs('input[name=dir]').value, n=parseInt(qs('[data-qrf-n]').value,10)||1, u=qs('[data-qrf-unit]').value;
              t=(dr==='future'?'+':dr==='past'?'−':'±')+n+' '+UNITS[u][n===1?0:1];
              var rf=qs('[data-qrf-ref]'); if(rf.value!==rf.dataset.qrfRef){var p=rf.value.split('-'); t+=' ${t("filter.quick.ref").toLowerCase()} '+p[2]+'.'+p[1]+'.'+(p[0]===rf.dataset.qrfRef.slice(0,4)?'':p[0]);}
            }
            var dt='';
            if(m==='custom'){ var di=f.querySelectorAll('[data-qrf-fields=custom] input[type=date]'); dt=formatRange(di[0].value,di[1].value,TODAY,RL); }
            init={mode:m,label:t,date:dt,id:''};
            ed.dataset.applied='1'; apply(m,t,dt); ed.hidePopover();
          });
          qs('[data-qrf-today]').addEventListener('click',function(){var r=qs('[data-qrf-ref]'); r.value=r.dataset.qrfRef; sync();});
          f.addEventListener('input',sync);
          f.addEventListener('submit',function(){
            ed.dataset.applied='1';
            var r=qs('[data-qrf-ref]'); if(r.value===r.dataset.qrfRef) r.disabled=true; // heute = Standard, nicht in die URL
          });
        })();
      `,
        }}
      />
    </Wrap>
  );
}
