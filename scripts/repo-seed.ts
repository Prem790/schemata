import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { config } from "@/lib/config";
import { dbEnabled, closeDb } from "@/lib/db/pool";
import { estimatedRepoCost } from "@/lib/db/usageLog";
import { ENGINE_VERSION } from "@/lib/repo/engine";
import {
  parseSeedList,
  seedPlan,
  seedRepos,
  type SeedRow,
} from "@/lib/repo/seed";

function positive(value: string, label: string) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw Error("Invalid " + label);
  return Number(value);
}
async function main() {
  const { values } = parseArgs({
    options: {
      list: { type: "string", default: "scripts/seed-repos.txt" },
      limit: { type: "string" },
      concurrency: { type: "string", default: "2" },
      // Runs of one commit vary: make up to N analyses per repository and keep the best (lib/repo/seed.ts).
      "best-of": { type: "string", default: "2" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  const dry = values["dry-run"];
  const concurrency = positive(values.concurrency, "concurrency");
  if (concurrency > 8) throw Error("Concurrency must be between 1 and 8.");
  const bestOf = positive(values["best-of"], "best-of");
  if (bestOf > 3) throw Error("Best of must be between 1 and 3.");
  const repos = parseSeedList(readFileSync(values.list, "utf8")).slice(
    0,
    values.limit === undefined ? undefined : positive(values.limit, "limit"),
  );
  if (!repos.length) throw Error("Empty repository list.");
  if (!dry && !dbEnabled())
    throw Error("A database and matching worker are required for seeding.");
  const median = dbEnabled()
    ? await estimatedRepoCost()
    : config.spendEstimates.repo;
  const plan = seedPlan(repos, median * bestOf);
  console.log(
    `Engine v${ENGINE_VERSION}, ${repos.length} repositories, best of ${bestOf}, concurrency ${concurrency}. Estimated USD ${plan.estimatedUsd.toFixed(4)} at ${median.toFixed(6)} per analysis × ${bestOf} before cache and size skips.`,
  );
  mkdirSync("dist", { recursive: true });
  const save = (rows: SeedRow[]) => {
    const file = "dist/seed-results.json";
    const tmp = file + "." + process.pid + ".tmp";
    writeFileSync(
      tmp,
      JSON.stringify(
        {
          engine: ENGINE_VERSION,
          dryRun: dry,
          total: repos.length,
          estimatedUsd: plan.estimatedUsd,
          rows,
        },
        null,
        2,
      ) + "\n",
    );
    renameSync(tmp, file);
  };
  const rows = dry
    ? plan.rows
    : await seedRepos(
        repos,
        concurrency,
        (rows) => {
          save(rows);
          const last = rows[rows.length - 1];
          console.log(
            `[${rows.length}/${repos.length}] ${last.repo} ${last.status}${last.runs ? ` (runs ${last.runs}${last.kept ? `, kept ${last.kept}` : ""})` : ""}`,
          );
        },
        bestOf,
      );
  save(rows);
  console.table(
    rows.map(({ repo, status, runs, kept, seconds, usd, parts, crossings, reason }) => ({
      repo,
      status,
      runs,
      kept,
      seconds,
      usd,
      parts,
      crossings,
      reason,
    })),
  );
  if (dry) {
    console.log("Dry run only. No GitHub requests or jobs.");
    return;
  }
  const done = rows.filter(
    (r) => !["budget", "pending"].includes(r.status),
  ).length;
  console.log(
    `${done}/${repos.length} processed. Known cost USD ${rows.reduce((n, r) => n + (r.usd ?? 0), 0).toFixed(6)}. ${rows.filter((r) => r.usd === null).length} unpriced or pending.`,
  );
  if (rows.some((r) => r.status === "budget"))
    console.log("Daily budget reached. Rerun after capacity returns.");
  if (rows.some((r) => r.status === "failed" || r.status === "pending"))
    process.exitCode = 1;
}
main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(closeDb);
