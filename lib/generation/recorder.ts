import { reportProblem } from "@/lib/problems";
import * as store from "@/lib/db/store";
import type { GenerationEvent } from "./orchestrator";

/**
 * Saves a generation as its events stream past: the spec when it's ready, each diagram as it finishes,
 * and the final status. Writes are queued in order and never block or break the stream; a database
 * hiccup is logged and the user still gets their diagrams. Call `flush()` before closing the response,
 * so reloading the chat right after "done" shows everything.
 */
export function createRecorder(target: { conversationId: string; versionId: string; versionNo: number }, model: string) {
  let chain: Promise<void> = Promise.resolve();
  let failed = false;
  const run = (label: string, fn: () => Promise<void>) => {
    chain = chain.then(fn).catch((err) => {
      failed = true;
      reportProblem("database", `could not save ${label}`, err);
    });
  };

  return {
    record(e: GenerationEvent) {
      switch (e.event) {
        case "spec":
          run("spec", async () => {
            await store.saveSpec(target.versionId, e.data);
            await store.titleFromSpec(target.conversationId, target.versionNo, e.data.spec.title);
          });
          break;
        case "diagram_completed":
        case "diagram_failed":
          run("diagram", () => store.saveDiagram(target.versionId, e.data));
          break;
        case "answer":
          run("answer", () => store.saveAnswer(target.versionId, e.data.text));
          break;
        case "error":
          run("error", () => store.failVersion(target.versionId, e.data.message));
          break;
        case "done":
          run("done", () =>
            store.finishVersion(target.versionId, {
              status: e.data.status,
              model: e.data.breakdown?.models.join(", ") || model,
              timings: { ...e.data.timings, ...(e.data.breakdown ? { breakdown: e.data.breakdown } : {}) } as unknown as Record<string, number>,
              totalMs: e.data.totalMs,
            }),
          );
          break;
      }
    },
    /** Waits for every queued write. Resolves to false if any write failed. */
    async flush(): Promise<boolean> {
      await chain;
      return !failed;
    },
  };
}
