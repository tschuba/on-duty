import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Regeltests für docs/style-guide.md: Regeln, die sich per Textsuche prüfen lassen.
// Bei einem Treffer die Regel im Guide lesen, nicht die Allowlist hier erweitern.

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) =>
    statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
  );

const sources = walk("src").filter((f) => !f.startsWith("src/tests/"));
const tsx = sources.filter((f) => f.endsWith(".tsx"));
const read = (f: string) => readFileSync(f, "utf8");

const offenders = (files: string[], re: RegExp) =>
  files.filter((f) => re.test(read(f))).map((f) => f.replace(/^src\//, ""));

describe("style-guide Regeln", () => {
  it("<h1> nur in PageHeader (Ausnahme: Fehlerseiten, Login, 403-Fallback)", () => {
    const allowed = new Set([
      "components/page-header.tsx",
      "components/error-pages.tsx",
      "routes/login.tsx",
      "routes/organisation.tsx", // 403-Fallback als String
    ]);
    expect(offenders(tsx, /<h1[\s>]/).filter((f) => !allowed.has(f))).toEqual([]);
  });

  it("keine eigenen @max-…-Schwellen für hideLabel", () => {
    const allowed = new Set([
      "@max-[1090px]:hidden",
      "@max-3xl:hidden",
      "hidden",
      "@max-2xl:hidden",
    ]);
    const bad: string[] = [];
    for (const f of sources.filter((x) => /\.tsx?$/.test(x))) {
      for (const m of read(f).matchAll(/hideLabel[=:]\s*\{?\s*"([^"]*)"/g)) {
        if (!allowed.has(m[1])) bad.push(`${f}: ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("@max-[…px] nur mit 890 px und 1090 px", () => {
    const bad: string[] = [];
    for (const f of tsx) {
      for (const m of read(f).matchAll(/@max-\[(\d+)px\]/g)) {
        if (m[1] !== "890" && m[1] !== "1090") bad.push(`${f}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("keine Hex-Farben im Markup (Ausnahmen: theme-color-Meta, QR-Code)", () => {
    const allowed = new Set(["components/layout.tsx", "components/qr-code.tsx"]);
    const bad = offenders(tsx, /["'`(]\s*#[0-9a-fA-F]{3,8}\b(?![\w-])/).filter(
      (f) => !allowed.has(f),
    );
    expect(bad).toEqual([]);
  });

  it("keine Arbitrary-Farbwerte (bg-[#…], text-[rgb(…)] usw.)", () => {
    expect(offenders(tsx, /\b(?:bg|text|border|ring|fill|stroke)-\[(?:#|rgb|hsl|oklch)/)).toEqual(
      [],
    );
  });

  it("StatCard und Hilfe-Link nicht nachbauen", () => {
    // `class="stat …"` nur in StatCard (mail-templates nutzt daisyUI `stat` bewusst ohne Karte).
    expect(
      offenders(tsx, /class=\{?[`"]stat bg-base-200/).filter(
        (f) => f !== "components/stat-card.tsx",
      ),
    ).toEqual([]);
    // HelpLink kapselt die Klassen; kein Handbau im Titel.
    expect(
      offenders(tsx, /btn-circle btn-sm ml-2 align-middle/).filter(
        (f) => f !== "components/help-link.tsx",
      ),
    ).toEqual([]);
  });

  it("ViewGrid/ViewField/RowAction/StatCard nur einmal definiert", () => {
    const defs = [
      "ViewGrid",
      "ViewField",
      "RowAction",
      "StatCard",
      "StatGrid",
      "StatsBar",
      "Pager",
    ];
    const bad: string[] = [];
    for (const n of defs) {
      const re = new RegExp(`(?:function|const)\\s+${n}\\b`);
      const files = offenders(tsx, re);
      if (files.length !== 1) bad.push(`${n}: ${files.join(", ")}`);
    }
    expect(bad).toEqual([]);
  });

  it(".filter-bar nur in den dokumentierten Sonderfällen", () => {
    const allowed = new Set(["routes/admin.tsx", "routes/import.tsx", "components/layout.tsx"]);
    expect(offenders(tsx, /filter-bar/).filter((f) => !allowed.has(f))).toEqual([]);
  });

  it("Icons: nur Tabler, keine Heroicons-Namen", () => {
    const re = /icon-\[(?!tabler--)[a-z]+--|heroicons?/i;
    expect(
      offenders(
        sources.filter((f) => /\.tsx?$/.test(f)),
        re,
      ),
    ).toEqual([]);
  });

  it("alle verwendeten Tabler-Icons existieren im Iconset", () => {
    const set = JSON.parse(
      readFileSync("node_modules/@iconify-json/tabler/icons.json", "utf8"),
    ) as {
      icons: Record<string, unknown>;
      aliases?: Record<string, unknown>;
    };
    const known = new Set([...Object.keys(set.icons), ...Object.keys(set.aliases ?? {})]);
    const bad = new Set<string>();
    for (const f of sources.filter((x) => /\.tsx?$/.test(x))) {
      for (const m of read(f).matchAll(/icon-\[tabler--([a-z0-9-]+)\]/g)) {
        if (!known.has(m[1])) bad.add(`${f}: ${m[1]}`);
      }
    }
    expect([...bad]).toEqual([]);
  });
});
