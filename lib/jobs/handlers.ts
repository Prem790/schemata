import { repoAnalysisHandler } from "./repoAnalysis";
import type { JobHandler } from "./worker";

/** The job kinds the worker runs, by name. */
export const HANDLERS: Record<string, JobHandler> = {
  repo_analysis: repoAnalysisHandler,
};
