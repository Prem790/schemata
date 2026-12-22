// Queues a fresh analysis of one repository's latest commit, free and counted towards no limit, like an admin's
// Regenerate on the repository page, then waits for the worker and prints what it made.
//   npm run repo:analyse -- owner/repo [--no-wait]
// The worker must be running (npm run worker) against the same database.
import { startUncountedRepoRun } from "@/lib/db/rateLimit";
import { analysisFor } from "@/lib/db/repos";
import { closeDb } from "@/lib/db/pool";
import { enqueue, getJob } from "@/lib/jobs/queue";
import type { RepoJobPayload } from "@/lib/jobs/repoAnalysis";
import { checkRepo } from "@/lib/repo/check";
import { ENGINE_VERSION } from "@/lib/repo/engine";
import { parseRepoName, repoPagePath } from "@/lib/repo/names";
import { repoJobKey } from "@/lib/repo/state";

async function main() {
  const args = process.argv.slice(2);
  const target = args.find((a) => !a.startsWith("--"));
  const [owner, name] = (target ?? "").replace(/^https:\/\/github\.com\//, "").split("/");
  const names = parseRepoName(owner ?? "", name ?? "");
  if (!names) throw new Error("Usage: npm run repo:analyse -- owner/repo [--no-wait]");

  const check = await checkRepo(names.owner, names.name, { force: true });
  if (!check.ok) throw new Error(check.message);
  const repo = check.repo;
  if (!repo.latestSha) throw new Error("Couldn't read the latest commit. Try again in a minute.");

  const eventId = await startUncountedRepoRun(null, "cli");
  const payload: RepoJobPayload = { repoId: repo.id, sha: repo.latestSha, distinctId: "cli", force: true, engineVersion: ENGINE_VERSION };
  const job = await enqueue("repo_analysis", payload, { dedupeKey: repoJobKey(repo.id, repo.latestSha), eventId, maxAttempts: 1 });
  console.log(`${job.existing ? "Already running" : "Queued"}: ${repo.owner}/${repo.name} @ ${repo.latestSha.slice(0, 7)}, engine v${ENGINE_VERSION} (job ${job.id})`);
  if (args.includes("--no-wait")) return;

  let last = "";
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    const j = await getJob(job.id);
    if (!j) throw new Error("The job disappeared.");
    const line = j.progress ?? j.status;
    if (line !== last) console.log(`  ${(last = line)}`);
    if (j.status === "failed") throw new Error(`Failed: ${j.error}`);
    if (j.status === "done") break;
  }
  const a = await analysisFor(repo.id, repo.latestSha, ENGINE_VERSION);
  if (a) {
    const cost = a.costUsd === null ? "cost unknown (model not in LLM_PRICES)" : `$${a.costUsd.toFixed(4)}`;
    console.log(`Done: engine v${a.engineVersion} · ${a.model}${a.isMock ? " (mock)" : ""} · ${((a.totalMs ?? 0) / 1000).toFixed(1)} s · ${cost}`);
    console.log(`  ${a.graph.parts.length} parts, ${a.graph.groups.length} groups, ${a.graph.edges.length} arrows`);
    console.log(`  Open: ${repoPagePath(repo.owner, repo.name)}`);
  }
}

main()
  .catch((err) => {
    console.error((err as Error).message);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
