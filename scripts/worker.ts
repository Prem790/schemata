// The background worker: its own container (docker-compose.prod.yml, same image, `node worker.js`), so a crash here
// never affects the web app. Bundled into one file with esbuild during the image build (npm run build:worker).
import os from "node:os";
import * as Sentry from "@sentry/node";
import { config } from "@/lib/config";
import { closeDb, db } from "@/lib/db/pool";
import { HANDLERS } from "@/lib/jobs/handlers";
import { tidy } from "@/lib/db/tidy";
import { scrubEvent, scrubText } from "@/lib/scrub";
import { runWorker } from "@/lib/jobs/worker";
import { recheckRepos } from "@/lib/repo/check";
import { dailyMaps } from "@/lib/repo/daily";

const id = `${os.hostname()}:${process.pid}`;
const log = (msg: string) => console.log(`[worker] ${msg}`);

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV,
    serverName: "worker",
    tracesSampleRate: 0,
    beforeSend: (event) => scrubEvent(event),
    // Errors only: no tracing, so the automatic instrumentation (which also doesn't work in a bundled file) is off.
    defaultIntegrations: false,
    enableOpenTelemetrySetup: false,
    enableRuntimeChannelInjection: false,
    integrations: [
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
    ],
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], stackFrameVariables: false },
  });
}

async function main() {
  // Waits for the database and its migrations (the app runs them too; a lock keeps them from clashing).
  for (let attempt = 1; ; attempt++) {
    try {
      await db();
      break;
    } catch (err) {
      if (attempt >= 30) throw err;
      log(`database not ready (${(err as Error).message}), retrying in 2 s`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  const stop = new AbortController();
  for (const sig of ["SIGTERM", "SIGINT"] as const) process.once(sig, () => (log(`${sig}: stopping`), stop.abort()));

  // One round at a time; a failed round is only logged, the next minute tries again.
  let rechecking = false;
  let tidied = 0;
  let daily = "";
  const recheck = setInterval(async () => {
    if (rechecking) return;
    rechecking = true;
    await recheckRepos().catch((err) => console.error("[worker] repository check failed:", (err as Error)?.message ?? err));
    const step = await dailyMaps().catch((err) => (console.error("[worker] morning maps failed:", (err as Error)?.message ?? err), "error"));
    if (step !== daily && step !== "busy") log(`morning maps: ${step}`);
    if (step !== "busy") daily = step;
    if (Date.now() - tidied > 10 * 60_000) {
      tidied = Date.now();
      await tidy().catch((err) => console.error("[worker] housekeeping failed:", (err as Error)?.message ?? err));
    }
    rechecking = false;
  }, 60_000);

  if (config.aiOff) log("AI is off (AI_OFF): jobs wait in the queue");
  log(`started (${config.workerConcurrency} at a time; kinds: ${Object.keys(HANDLERS).join(", ") || "none yet"})`);
  await runWorker({
    id,
    // Switched off: jobs wait in the queue, and run when AI is on again.
    handlers: config.aiOff ? {} : HANDLERS,
    concurrency: config.workerConcurrency,
    signal: stop.signal,
    log,
    onError: (err, job) => {
      console.error("[worker] error:", scrubText((err as Error)?.message ?? String(err)));
      Sentry.captureException(err, job ? { tags: { job_kind: job.kind }, extra: { job_id: job.id } } : undefined);
    },
  });
  clearInterval(recheck);
  await Sentry.flush(2000).catch(() => {});
  await closeDb();
  log("stopped");
}

main().catch(async (err) => {
  console.error("[worker] fatal:", scrubText((err as Error)?.stack ?? String(err)));
  Sentry.captureException(err);
  await Sentry.flush(2000).catch(() => {});
  process.exit(1);
});
