import { PlainError } from "@/lib/problems";
import { type Job, claim, complete, fail, requeueMine, requeueStuck, setProgress, stillWorking } from "./queue";

/** Thrown by a handler for errors a retry can't fix (for example a private repository): the job fails at once. */
export class PermanentJobError extends Error {}
/** Thrown by a handler for a passing problem (a busy service): the job is tried again later. */
export class RetryableJobError extends Error {}

const NETWORK_CODES = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"]);
const TRANSIENT_TEXT = /\b(429|50[0-4])\b|rate limit|overloaded|timed out|timeout|socket hang up|fetch failed|could not be reached|try again in a minute/i;

/**
 * Whether a retry might succeed: network trouble, rate limits, timeouts and 5xx answers, and a lost database
 * connection. Anything else (a bad answer that failed its checks, a bug) fails at once rather than costing two more
 * model runs.
 */
export function isRetryable(err: unknown): boolean {
  if (err instanceof RetryableJobError) return true;
  if (err instanceof PermanentJobError || !(err instanceof Error)) return false;
  // An AI error in words for visitors: what really happened is underneath.
  if (err instanceof PlainError) return isRetryable(err.cause);
  const e = err as Error & { status?: number; code?: string; cause?: unknown };
  if (typeof e.status === "number") return e.status === 429 || e.status >= 500;
  if (e.code && (NETWORK_CODES.has(e.code) || /^(08|57P)/.test(e.code))) return true;
  if (e.name === "AbortError" || e.name === "TimeoutError") return true;
  if (e.cause instanceof Error && isRetryable(e.cause)) return true;
  return TRANSIENT_TEXT.test(e.message);
}

export type JobContext = {
  /** Updates the progress line shown on the page. */
  progress: (text: string) => Promise<void>;
  /** Aborted when the worker is shutting down; long steps should stop early. */
  signal: AbortSignal;
};
export type JobHandler = (job: Job, ctx: JobContext) => Promise<unknown>;

export type WorkerOptions = {
  id: string;
  handlers: Record<string, JobHandler>;
  /** Jobs run at the same time. */
  concurrency: number;
  /** How often to look for new jobs when idle. */
  pollMs?: number;
  /** Stops claiming when aborted; running jobs get `graceMs` to finish, then go back in the queue. */
  signal: AbortSignal;
  /** How often a running job says it is still being worked on, so it isn't taken for a crashed one. */
  heartbeatMs?: number;
  graceMs?: number;
  onError?: (err: unknown, job?: Job) => void;
  log?: (msg: string) => void;
};

/**
 * Runs jobs until `signal` is aborted: at most `concurrency` at once, oldest first. Every minute it also puts back
 * jobs left running by a worker that died. Resolves when stopped and every running job has finished or been put back.
 */
export async function runWorker(opts: WorkerOptions): Promise<void> {
  const { id, handlers, concurrency, signal } = opts;
  const heartbeatMs = opts.heartbeatMs ?? 60_000;
  const pollMs = opts.pollMs ?? 2000;
  const log = opts.log ?? (() => {});
  const kinds = Object.keys(handlers);
  const running = new Map<string, Promise<void>>();
  const jobSignal = new AbortController();
  let lastSweep = 0;

  const run = async (job: Job) => {
    const handler = handlers[job.kind];
    // A job that hangs for good must still be given up on: after 45 minutes it stops saying it is alive.
    const giveUp = Date.now() + 45 * 60_000;
    const heartbeat = setInterval(() => {
      if (Date.now() < giveUp) void stillWorking(job.id, id).catch(() => {});
    }, heartbeatMs);
    try {
      log(`job ${job.id} (${job.kind}) attempt ${job.attempts}`);
      const result = await handler(job, { progress: (t) => setProgress(job.id, t, id), signal: jobSignal.signal });
      if (jobSignal.signal.aborted) return; // shutting down: put back below, not marked done half-way
      const mine = await complete(job.id, result ?? null, id);
      log(mine ? `job ${job.id} done` : `job ${job.id} finished, but another worker had taken it over`);
    } catch (err) {
      if (jobSignal.signal.aborted) return;
      const final = !isRetryable(err);
      const retry = await fail(job.id, (err as Error)?.message ?? String(err), { final, workerId: id }).catch(() => false);
      log(`job ${job.id} failed${retry ? ", will retry" : ""}: ${(err as Error)?.message}`);
      // Expected failures (a private repository, a busy service) aren't bugs; anything else goes to error tracking.
      if (!(err instanceof PermanentJobError) && !(err instanceof RetryableJobError) && !(err instanceof PlainError)) opts.onError?.(err, job);
    } finally {
      clearInterval(heartbeat);
    }
  };

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
    });

  // Nobody else has our name, so what is still marked as ours was cut off when this worker last stopped.
  let fresh = true;
  while (!signal.aborted) {
    try {
      if (Date.now() - lastSweep > 60_000) {
        lastSweep = Date.now();
        const n = await requeueStuck(10, fresh ? id : undefined);
        fresh = false;
        if (n) log(`put ${n} stuck job(s) back in the queue`);
      }
      let claimed = false;
      while (running.size < concurrency && !signal.aborted) {
        const job = await claim(id, kinds);
        if (!job) break;
        claimed = true;
        const p = run(job).finally(() => running.delete(job.id));
        running.set(job.id, p);
      }
      // Wake up when a slot frees, or after pollMs when idle.
      if (running.size >= concurrency) await Promise.race([...running.values(), sleep(pollMs)]);
      else if (!claimed) await sleep(pollMs);
    } catch (err) {
      opts.onError?.(err);
      await sleep(pollMs * 2);
    }
  }

  // Shutting down: give running jobs a moment, then put the rest back for another worker.
  if (running.size) {
    log(`stopping: waiting for ${running.size} job(s)`);
    await Promise.race([Promise.allSettled(running.values()), new Promise((r) => setTimeout(r, opts.graceMs ?? 20_000))]);
    if (running.size) {
      const ids = [...running.keys()];
      jobSignal.abort();
      const n = await requeueMine(id, ids).catch(() => 0);
      log(`put ${n} unfinished job(s) back in the queue`);
    }
  }
}
