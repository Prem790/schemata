import { captureException } from "@sentry/node";
import { scrubText } from "@/lib/scrub";

/** An error whose message is written for the visitor. Any other error is shown to them only as `fallback`. */
export class PlainError extends Error {}

export function plainMessage(err: unknown, fallback: string): string {
  return err instanceof PlainError ? err.message : fallback;
}

type Area = "ai" | "plantuml" | "database" | "email" | "health";
const QUIET_MS = 10 * 60_000;
const lastSent = new Map<string, number>();

/**
 * Something we depend on failed, and the visitor was told so politely. Without this nobody else would know: it goes to
 * the log every time, and to Sentry at most once every 10 minutes per `kind`, as one issue that fills up.
 */
export function reportProblem(area: Area, kind: string, err: unknown): void {
  const message = scrubText(err instanceof Error ? err.message : String(err)).slice(0, 500);
  console.error(`[${area}] ${kind}:`, message);
  const key = `${area}:${kind}`;
  const now = Date.now();
  if (now - (lastSent.get(key) ?? 0) < QUIET_MS) return;
  lastSent.set(key, now);
  const report = new Error(`${area}: ${kind}: ${message}`);
  report.name = "Problem";
  captureException(report, { tags: { area, kind }, fingerprint: [area, kind] });
}

/** For tests: report the next problem even if the same one was just sent. */
export const resetProblems = () => lastSent.clear();
