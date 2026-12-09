import { SpanStatusCode, trace } from "@opentelemetry/api";

const tracer = trace.getTracer("on-duty");

// Eigener Span um eine Phase eines Requests (Laden, Filtern, Rendern), damit das Monitoring
// zeigt, wo Zeit außerhalb der DB bleibt. Ohne SDK ein No-op (API liefert dann Nicht-Aufzeichner).
export async function withSpan<T>(name: string, fn: () => Promise<T> | T): Promise<T> {
  return tracer.startActiveSpan(name, async (span) => {
    try {
      return await fn();
    } catch (err) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw err;
    } finally {
      span.end();
    }
  });
}
