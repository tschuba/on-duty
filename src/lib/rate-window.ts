import { metrics } from "@opentelemetry/api";

/**
 * Bounded in-memory limiters. Both keep at most `maxKeys` entries so a flood of new keys (many IPs, IPv6)
 * cannot grow the process without limit, and both report to OpenTelemetry (no-op without an SDK):
 *   on_duty.ratelimit.keys            gauge      keys currently held
 *   on_duty.ratelimit.evictions       counter    live keys dropped because the cap was reached
 *   on_duty.ratelimit.sweep.duration  histogram  seconds per cleanup pass (only passes that ran)
 *
 * Reading the numbers later:
 *  - evictions stay 0 and keys stay below ~10 % of the cap: nothing to change.
 *  - evictions > 0: check the access logs. Attack traffic -> consider a proxy limit; real traffic -> raise the cap.
 *  - nodejs.eventloop.delay.max above ~50 ms together with high sweep.duration: investigate the pass.
 *
 * shortcut: in-memory per process, counted per instance when running several; upgrade to a shared store then.
 */
export const DEFAULT_MAX_KEYS = 10_000;
export const FULL_SWEEP_RETRY_MS = 1000;

const meter = metrics.getMeter("on-duty");
const evictionCounter = meter.createCounter("on_duty.ratelimit.evictions", {
  description: "Live rate-limit keys dropped at the key cap",
});
const sweepHistogram = meter.createHistogram("on_duty.ratelimit.sweep.duration", {
  unit: "s",
  description: "Duration of a rate-limit cleanup pass",
});
const keysGauge = meter.createObservableGauge("on_duty.ratelimit.keys", {
  description: "Keys currently held by a rate limiter",
});
const sizes = new Map<string, () => number>();
keysGauge.addCallback((r) => {
  for (const [name, size] of sizes) r.observe(size(), { name });
});

/** Runs a cleanup pass and records its duration. */
export function timedSweep(name: string, sweep: () => void): void {
  const start = performance.now();
  sweep();
  sweepHistogram.record((performance.now() - start) / 1000, { name });
}
export function countEviction(name: string, n = 1): void {
  if (n > 0) evictionCounter.add(n, { name });
}
export function registerSize(name: string, size: () => number): void {
  sizes.set(name, size);
}

/**
 * Sliding window: `limited(key)` records a hit and returns true once more than `max` hits fall into `windowMs`.
 * `recent(key, ms, now)` counts hits of a key in a shorter span (for burst limits).
 */
export function slidingWindow(
  name: string,
  max: number,
  windowMs = 60_000,
  maxKeys = DEFAULT_MAX_KEYS,
) {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;
  registerSize(name, () => hits.size);

  const sweep = (now: number) => {
    lastSweep = now;
    timedSweep(name, () => {
      for (const [k, ts] of hits)
        if (ts.length === 0 || now - ts[ts.length - 1] >= windowMs) hits.delete(k);
    });
  };

  function limited(key: string, now = Date.now()): boolean {
    if (now - lastSweep >= windowMs) sweep(now);
    let ts = hits.get(key);
    if (!ts) {
      if (hits.size >= maxKeys) {
        // A full map of live keys stays full: sweeping on every insert would cost O(n) each time. Retry at most once a second.
        if (now - lastSweep >= FULL_SWEEP_RETRY_MS) sweep(now);
        // Still full: every key is live. Drop the oldest-inserted one (Map keeps insertion order).
        if (hits.size >= maxKeys) {
          hits.delete(hits.keys().next().value as string);
          countEviction(name);
        }
      }
      ts = [];
    } else {
      hits.delete(key); // re-insert below so insertion order follows last use
    }
    const recent = ts.filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(key, recent);
    return recent.length > max;
  }

  const recent = (key: string, ms: number, now = Date.now()) =>
    (hits.get(key) ?? []).filter((t) => now - t < ms).length;
  return { limited, recent, size: () => hits.size };
}
