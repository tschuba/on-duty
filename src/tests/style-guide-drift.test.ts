import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Drift-Test für docs/style-guide.md: fängt gelöschte/umbenannte Dateien und
// gebrochene Verweise zwischen Doku und Code. Inhaltliche Drift fängt er nicht.

const GUIDE = "docs/style-guide.md";
const guide = readFileSync(GUIDE, "utf8");

const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) =>
    statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
  );

const strip = (s: string) => s.replace(/`/g, "").trim();
const slug = (h: string) =>
  strip(h)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");

const headings = guide
  .split("\n")
  .filter((l) => /^#{1,6}\s/.test(l))
  .map((l) => strip(l.replace(/^#+\s+/, "")));

// Begriffe, auf die der Code verweisen darf: Überschriften, fette Leitbegriffe, Listen-Leitbegriffe.
const terms = new Set<string>(headings);
for (const m of guide.matchAll(/^\s*(?:[-*]\s+)?\*\*([^*]+?)\*\*/gm))
  terms.add(m[1].replace(/:$/, ""));
for (const m of guide.matchAll(/^\s*-\s+([^(:*`\n]+?)\s*(?:\(|:)/gm)) terms.add(m[1].trim());

describe("style-guide drift", () => {
  it("genannte Dateipfade existieren", () => {
    const paths = new Set(
      [...guide.matchAll(/\b((?:src|docs|public)\/[A-Za-z0-9_./-]*[A-Za-z0-9_])/g)].map(
        (m) => m[1],
      ),
    );
    const missing = [...paths].filter((p) => !existsSync(p));
    expect(missing).toEqual([]);
  });

  it("interne Anker zeigen auf Überschriften", () => {
    const slugs = new Set(headings.map(slug));
    const anchors = [...guide.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]);
    expect(anchors.filter((a) => !slugs.has(a))).toEqual([]);
  });

  it("Komponentenindex: Datei und Export existieren", () => {
    const section = guide.split("## Komponentenindex")[1] ?? "";
    const rows = [...section.matchAll(/^\|\s*(.+?)\s*\|\s*`(src\/[^`]+)`\s*\|/gm)];
    expect(rows.length).toBeGreaterThan(10);
    const missing: string[] = [];
    for (const [, names, file] of rows) {
      const code = existsSync(file) ? readFileSync(file, "utf8") : "";
      for (const [, n] of names.matchAll(/`([A-Z]\w*)`/g)) {
        const ownFile = /ToggleFilter/.test(n) ? "src/components/toggle-filter.tsx" : file;
        const src = ownFile === file ? code : readFileSync(ownFile, "utf8");
        if (!new RegExp(`export (async )?(function|const) ${n}\\b`).test(src))
          missing.push(`${n} in ${ownFile}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("Verweise auf die Rationale-Datei zeigen auf existierende Abschnitte", () => {
    const rationale = readFileSync("docs/style-guide-rationale.md", "utf8");
    const slugs = new Set(
      rationale
        .split("\n")
        .filter((l) => /^#{1,6}\s/.test(l))
        .map((l) => slug(l.replace(/^#+\s+/, ""))),
    );
    const anchors = [...guide.matchAll(/\]\(style-guide-rationale\.md#([^)]+)\)/g)].map(
      (m) => m[1],
    );
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors.filter((a) => !slugs.has(a))).toEqual([]);
  });

  it("Verweise aus dem Code auf den Guide zeigen auf existierende Abschnitte", () => {
    const broken: string[] = [];
    const files = walk("src").filter((f) => /\.(tsx?|css)$/.test(f));
    for (const f of files) {
      for (const line of readFileSync(f, "utf8").split("\n")) {
        if (!/style-?guide/i.test(line)) continue;
        const refs = [...line.matchAll(/„([^“"]+)["“]/g)].map((m) => m[1]);
        const plain = line.match(
          /style-guide\.md(?:,\s*Abschnitt|,|\s*→)\s+([A-ZÄÖÜ][\wäöüß-]*)\b(?!\s*[„“])/,
        );
        if (plain && refs.length === 0) refs.push(plain[1]);
        for (const r of refs)
          if (![...terms].some((t) => t === r || t.startsWith(`${r} (`)))
            broken.push(`${f}: „${r}“`);
      }
    }
    expect(broken).toEqual([]);
  });
});
