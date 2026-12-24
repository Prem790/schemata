import { REPO_JOB_KIND } from "@/lib/repo/engine";
import { repoAnalysisHandler } from "./repoAnalysis";
import type { JobHandler } from "./worker";

/** The job kinds the worker runs, by name. */
export const HANDLERS: Record<string, JobHandler> = {
  [REPO_JOB_KIND]: repoAnalysisHandler,
};
