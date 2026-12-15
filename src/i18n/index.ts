import { de } from "./de.js";

type DeKey = keyof typeof de;

/** Schlüssel mit dynamischem Suffix (`prefix.suffix`); der Cast auf `DeKey` steht nur hier statt an jeder Aufrufstelle. */
export function tDynamic(
  prefix: string,
  suffix: string,
  params?: Record<string, string | number>,
): string {
  return t(`${prefix}.${suffix}` as DeKey, params);
}

export function t(key: DeKey, params?: Record<string, string | number>): string {
  let s: string = de[key];
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.replaceAll(`{${k}}`, String(v));
    }
  }
  return s;
}
