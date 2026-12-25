// Runs the normal production queue against a separate holdout set. Requires a current worker.
// npm run repo:benchmark -- [owner/repo ...]  (one forced analysis per target, real provider charges)
const { spawn } = require("node:child_process");
const { buildSync } = require("esbuild");
const fs = require("node:fs");
const targets = process.argv.slice(2);
if (!targets.length) targets.push("gin-gonic/gin", "BurntSushi/ripgrep", "pmndrs/zustand", "prettier/prettier", "redis/redis-py", "gothinkster/react-redux-realworld-example-app");
buildSync({ entryPoints: ["scripts/repo-analyse.ts"], outfile: "dist/benchmark-cli.cjs", bundle:true, platform:"node",target:"node22", external:["pg-native"],define:{"import.meta.url":"__import_meta_url"},banner:{js:"const __import_meta_url = require('node:url').pathToFileURL(__filename).href;"} });
const rows = [];
async function run(slug) {
  const started = Date.now();
  const child = spawn(process.execPath, ["--env-file=.env","dist/benchmark-cli.cjs",slug,"--metrics"], {windowsHide:true,timeout:600000});
  let output = "";
  child.stdout.on("data", b => { output += b; process.stdout.write(b); });
  child.stderr.pipe(process.stderr);
  const code = await new Promise(resolve => child.once("close",resolve));
  const result = output.split("\n").find(s => s.startsWith("METRICS "));
  const row = { slug, elapsed: Date.now()-started, ok: code === 0 && !!result, ...(result ? JSON.parse(result.slice(8)) : {}) };
  rows.push(row);
  fs.writeFileSync(process.env.REPO_BENCH_OUTPUT || "dist/benchmark-results.json",JSON.stringify(rows,null,2));
  if (!row.ok || row.mock || !row.layout) process.exitCode = 1;
}
const pending = targets.values();
async function worker() { for (const slug of pending) await run(slug); }
Promise.all([worker(),worker()]).then(() => console.table(rows.map(({slug,ok,elapsed,cost,parts,visible,edges,geometry,unreachable,steps})=>({slug,ok,seconds:elapsed/1000,cost,parts:parts?.length,visible,edges,crossings:geometry?.crossings,unreachable,flows:steps?.length,steps:steps?.join("/")}))));
