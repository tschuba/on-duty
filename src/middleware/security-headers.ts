import { secureHeaders } from "hono/secure-headers";
import { env } from "../env.js";

/** Origin des Captcha-Dienstes (Cap), falls konfiguriert. */
function capOrigin(): string[] {
  if (!env.CAP_API_ENDPOINT) return [];
  try {
    return [new URL(env.CAP_API_ENDPOINT).origin];
  } catch {
    return [];
  }
}

/**
 * Sicherheits-Header für alle Antworten.
 * CSP vorerst nur Report-Only: viele Inline-Skripte, Erzwingen würde sie blockieren.
 * HSTS setzt der Reverse-Proxy.
 */
export const securityHeaders = secureHeaders({
  strictTransportSecurity: false,
  xFrameOptions: "SAMEORIGIN",
  referrerPolicy: "strict-origin-when-cross-origin",
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: false,
  crossOriginOpenerPolicy: false,
  contentSecurityPolicyReportOnly: {
    defaultSrc: ["'self'"],
    // Cap-Widget nutzt WebAssembly und einen Worker aus einer Blob-URL
    scriptSrc: ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'"],
    workerSrc: ["'self'", "blob:"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", "data:", "blob:"],
    fontSrc: ["'self'", "data:"],
    connectSrc: ["'self'", ...capOrigin()],
    frameSrc: ["'self'", ...capOrigin()],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'self'"],
    formAction: ["'self'"],
    // Without a target, Report-Only collects nothing (Safari warns about it). report-uri for older
    // engines, report-to + Reporting-Endpoints for current ones; both end in routes/csp-report.ts.
    reportUri: ["/csp-report"],
    reportTo: "csp",
  },
  reportingEndpoints: [{ name: "csp", url: "/csp-report" }],
});
