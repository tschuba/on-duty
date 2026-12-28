import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
await build({
  entryPoints: [`${root}src/browser/location-view.ts`],
  outfile: `${root}public/js/location-view.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/inventory-map.ts`],
  outfile: `${root}public/js/inventory-map.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/location-picker.ts`],
  outfile: `${root}public/js/location-picker.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/mail-placeholders.ts`],
  outfile: `${root}public/js/mail-placeholders.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/donor-picker.ts`],
  outfile: `${root}public/js/donor-picker.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/training-form.ts`],
  outfile: `${root}public/js/training-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/loan-form.ts`],
  outfile: `${root}public/js/loan-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/user-roles.ts`],
  outfile: `${root}public/js/user-roles.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/role-form.ts`],
  outfile: `${root}public/js/role-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/inventory-num-lists.ts`],
  outfile: `${root}public/js/inventory-num-lists.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/local-times.ts`],
  outfile: `${root}public/js/local-times.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/inspection-history-filter.ts`],
  outfile: `${root}public/js/inspection-history-filter.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/inspection-rows.ts`],
  outfile: `${root}public/js/inspection-rows.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/inventory-form-toggle.ts`],
  outfile: `${root}public/js/inventory-form-toggle.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/batch-assignments.ts`],
  outfile: `${root}public/js/batch-assignments.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/form-fields-popover.ts`],
  outfile: `${root}public/js/form-fields-popover.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/page-size-restore.ts`],
  outfile: `${root}public/js/page-size-restore.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/trix-no-files.ts`],
  outfile: `${root}public/js/trix-no-files.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/permission-form.ts`],
  outfile: `${root}public/js/permission-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/config-form.ts`],
  outfile: `${root}public/js/config-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/menu.ts`],
  outfile: `${root}public/js/menu.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/popovers.ts`],
  outfile: `${root}public/js/popovers.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/entity-picker.ts`],
  outfile: `${root}public/js/entity-picker.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/permission-picker.ts`],
  outfile: `${root}public/js/permission-picker.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/multi-select-filter.ts`],
  outfile: `${root}public/js/multi-select-filter.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/application-links.ts`],
  outfile: `${root}public/js/application-links.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/chip-input.ts`],
  outfile: `${root}public/js/chip-input.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
// ES-Module: der Kalender wird nicht mitgebündelt, sondern zur Laufzeit aus /js/vanilla-calendar.min.js geladen.
const vanillaCalendarExternal = {
  name: "vanilla-calendar-external",
  setup(b) {
    b.onResolve({ filter: /^vanilla-calendar-pro$/ }, () => ({
      path: "/js/vanilla-calendar.min.js",
      external: true,
    }));
  },
};
for (const name of ["events-calendar", "lend-calendar"]) {
  await build({
    entryPoints: [`${root}src/browser/${name}.ts`],
    outfile: `${root}public/js/${name}.min.js`,
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2020",
    plugins: [vanillaCalendarExternal],
  });
}
await build({
  entryPoints: [`${root}src/browser/cash-form.ts`],
  outfile: `${root}public/js/cash-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/stats-bar.ts`],
  outfile: `${root}public/js/stats-bar.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/toggle-filter.ts`],
  outfile: `${root}public/js/toggle-filter.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/anniversary-year-form.ts`],
  outfile: `${root}public/js/anniversary-year-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/roles-reorder.ts`],
  outfile: `${root}public/js/roles-reorder.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/overlay.ts`],
  outfile: `${root}public/js/overlay.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/fiscal-start.ts`],
  outfile: `${root}public/js/fiscal-start.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/open-cash.ts`],
  outfile: `${root}public/js/open-cash.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/snow.ts`],
  outfile: `${root}public/js/snow.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/layout.ts`],
  outfile: `${root}public/js/layout.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/busy.ts`],
  outfile: `${root}public/js/busy.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/rsvp-swap-422.ts`],
  outfile: `${root}public/js/rsvp-swap-422.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/auto-show-modal.ts`],
  outfile: `${root}public/js/auto-show-modal.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/rsvp-list.ts`],
  outfile: `${root}public/js/rsvp-list.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/event-form.ts`],
  outfile: `${root}public/js/event-form.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/rsvp-filter.ts`],
  outfile: `${root}public/js/rsvp-filter.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
});
await build({
  entryPoints: [`${root}src/browser/sentry.ts`],
  outfile: `${root}public/js/sentry.min.js`,
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  define: {
    __APP_VERSION__: JSON.stringify(
      JSON.parse(readFileSync(`${root}package.json`, "utf8")).version,
    ),
  },
});
