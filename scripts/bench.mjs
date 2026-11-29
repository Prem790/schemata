#!/usr/bin/env node
/**
 * Latency benchmark: runs fixed prompts against a running app and reports where the time goes.
 *
 *   npm run bench                         # all cases, once, against http://localhost:3000
 *   npm run bench -- --runs 2             # repeat each case (Gemini's speed varies; medians get steadier)
 *   npm run bench -- --only sebi,hotel    # a subset
 *   npm run bench -- --delay 10           # pause 10 s between requests (stay under per-minute API quotas)
 *   npm run bench -- --compare bench-results/<file>.json   # show before → after medians against an earlier run
 *   BENCH_URL=http://localhost:3000 npm run bench
 *
 * Uses the app's own API (POST /api/generate?stream=false), so it measures exactly what users get, with the app's
 * real model and settings. Results are saved to bench-results/<timestamp>.json.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const URL_BASE = (process.env.BENCH_URL || "http://localhost:3000").replace(/\/+$/, "");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const RUNS = Math.max(1, Number(flag("runs", "1")) || 1);
const ONLY = flag("only", "")?.split(",").filter(Boolean) ?? [];
const COMPARE = flag("compare", "");
const DELAY_MS = Math.max(0, Number(flag("delay", "0")) || 0) * 1000;
const pause = () => (DELAY_MS ? new Promise((r) => setTimeout(r, DELAY_MS)) : Promise.resolve());
// A dedicated user so follow-ups work and benchmark chats are easy to spot (and delete) in the sidebar.
const USER = process.env.BENCH_USER || "bench@uml-chat.local";

const CASES = [
  {
    id: "sebi",
    prompt:
      "I am working on a compliance monitoring solution which will pull in the latest circulars from SEBI and parse them. Once it is parsed into a table of clauses, you will need to extract the following information:\n1. The new compliance requirements proposed by the regulator\n2. Gap analysis with my existing compliance setup\n3. The impact of these new compliance requirements on my organization at an IT and operational level",
    types: ["component", "sequence"],
    followUp: { prompt: "Add email alerts to compliance officers when a high-impact gap is found.", types: ["component", "sequence"] },
  },
  {
    id: "food",
    prompt:
      "Build a food delivery platform: customers browse restaurants and place orders, restaurants accept and prepare them, riders are assigned automatically and deliver, payments go through Razorpay, and customers get live order tracking and notifications.",
    types: ["component", "sequence", "activity"],
  },
  {
    id: "hotel",
    prompt: "Build a hotel booking system where guests search rooms, book and pay online, and receive a confirmation email.",
    types: ["class", "state"],
  },
  {
    id: "library",
    prompt: "A library system where members borrow and return books, reservations queue up when a book is out, and overdue loans get daily fines and email reminders.",
    types: ["class", "sequence"],
  },
];

/**
 * /api/generate needs a login. With API_TOKEN (from .env) the bench calls it as the owner and skips the per-user
 * limits; without it, it signs in as the bench user like a browser would, and the normal limits apply.
 */
let authHeaders;
async function auth() {
  if (authHeaders) return authHeaders;
  if (process.env.API_TOKEN) return (authHeaders = { Authorization: `Bearer ${process.env.API_TOKEN}` });
  const res = await fetch(`${URL_BASE}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: USER, name: "Benchmark" }),
  });
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  if (!res.ok || !cookie) throw new Error(`Could not sign in as ${USER} (HTTP ${res.status}). Set API_TOKEN in .env.`);
  console.warn("No API_TOKEN set: signed in as the bench user, so the normal usage limits apply (5 per 10 minutes).");
  return (authHeaders = { Cookie: cookie });
}

async function generate(body) {
  const t = Date.now();
  const res = await fetch(`${URL_BASE}/api/generate?stream=false`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await auth()) },
    body: JSON.stringify({ ...body, user_email: USER }),
    signal: AbortSignal.timeout(300_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  return { data, wallMs: Date.now() - t };
}

function summarize(id, kind, { data, wallMs }) {
  const b = data.timings?.breakdown ?? {};
  const diagrams = data.diagrams ?? [];
  const required = diagrams.reduce((n, d) => n + (d.required?.length ?? 0), 0);
  const missing = diagrams.reduce((n, d) => n + (d.missing?.length ?? 0), 0);
  return {
    id,
    kind,
    types: diagrams.map((d) => d.type),
    status: data.status,
    specMs: b.specMs ?? null,
    specFixMs: b.specFixMs ?? 0,
    routingMs: b.routingMs ?? 0,
    firstDiagramMs: b.firstDiagramMs ?? null,
    totalMs: b.totalMs ?? data.timings?.totalMs ?? null,
    wallMs,
    repairs: diagrams.reduce((n, d) => n + (d.repairs ?? 0), 0),
    reused: diagrams.filter((d) => d.mode === "reused").length,
    valid: diagrams.filter((d) => d.status !== "failed").length,
    count: diagrams.length,
    coverage: required ? (required - missing) / required : 1,
    issues: diagrams.reduce((n, d) => n + (d.issues?.length ?? 0), 0),
    llmCalls: b.llmCalls ?? null,
    tokensOut: b.tokensOut ?? null,
    models: b.models ?? [],
    lostMs: b.lostToRetriesMs ?? 0,
    retryErrors: b.retryErrors ?? [],
    fixReasons: b.specFixReasons ?? [],
    diagrams: b.diagrams ?? {},
  };
}

const s = (ms) => (ms == null ? "  —  " : `${(ms / 1000).toFixed(1)}s`.padStart(6));
const pct = (x) => `${Math.round(x * 100)}%`.padStart(5);
const median = (xs) => {
  const v = xs.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const max = (xs) => {
  const v = xs.filter((x) => x != null);
  return v.length ? Math.max(...v) : null;
};

function table(rows) {
  const head = "Case            Kind      Diagrams  Design  Fix     First   All     Repairs Reused Valid  Cover  Calls";
  console.log(`\n${head}\n${"─".repeat(head.length)}`);
  for (const r of rows) {
    console.log(
      `${r.id.padEnd(15)} ${r.kind.padEnd(9)} ${String(r.count).padEnd(9)} ${s(r.specMs)}  ${r.specFixMs ? s(r.specFixMs) : "  no  "}  ${s(r.firstDiagramMs)}  ${s(r.totalMs)}  ${String(r.repairs).padEnd(7)} ${String(r.reused).padEnd(6)} ${`${r.valid}/${r.count}`.padEnd(6)} ${pct(r.coverage)}  ${r.llmCalls ?? "—"}`,
    );
  }
  const fresh = rows.filter((r) => r.kind === "new");
  console.log("─".repeat(head.length));
  console.log(
    `${"Median (new)".padEnd(36)}${s(median(fresh.map((r) => r.specMs)))}          ${s(median(fresh.map((r) => r.firstDiagramMs)))}  ${s(median(fresh.map((r) => r.totalMs)))}`,
  );
  console.log(
    `${"Worst  (new)".padEnd(36)}${s(max(fresh.map((r) => r.specMs)))}          ${s(max(fresh.map((r) => r.firstDiagramMs)))}  ${s(max(fresh.map((r) => r.totalMs)))}`,
  );
  const fixRate = fresh.length ? fresh.filter((r) => r.specFixMs > 0).length / fresh.length : 0;
  const repairRate = rows.reduce((n, r) => n + r.count - r.reused, 0);
  const lost = rows.map((r) => r.lostMs);
  if (lost.some((x) => x > 0)) {
    console.log(`\nTime lost to failed model attempts / retry waits: median ${s(median(lost)).trim()}, worst ${s(max(lost)).trim()}`);
    console.log(`  e.g. ${[...new Set(rows.flatMap((r) => r.retryErrors))].slice(0, 2).join(" | ")}`);
  }
  const reasons = {};
  for (const r of rows) for (const why of r.fixReasons) {
    const kind = why.replace(/"[^"]*"/g, "…").slice(0, 70);
    reasons[kind] = (reasons[kind] ?? 0) + 1;
  }
  if (Object.keys(reasons).length) {
    console.log("\nWhy the design fix ran (most common):");
    for (const [why, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`  ${String(n).padStart(2)}× ${why}`);
  }
  console.log(
    `\nDesign fix needed: ${pct(fixRate).trim()} of new designs · repairs: ${rows.reduce((n, r) => n + r.repairs, 0)} across ${repairRate} drawn diagrams · valid: ${rows.reduce((n, r) => n + r.valid, 0)}/${rows.reduce((n, r) => n + r.count, 0)} · models: ${[...new Set(rows.flatMap((r) => r.models))].join(", ") || "?"}`,
  );
}

function slowestDiagrams(rows) {
  const all = rows.flatMap((r) =>
    Object.entries(r.diagrams)
      .filter(([, d]) => d.mode !== "reused")
      .map(([type, d]) => ({ c: `${r.id}/${type}`, ...d })),
  );
  all.sort((a, b) => b.drawMs + b.repairMs.reduce((x, y) => x + y, 0) - (a.drawMs + a.repairMs.reduce((x, y) => x + y, 0)));
  console.log("\nSlowest diagrams (draw + repairs):");
  for (const d of all.slice(0, 5)) {
    console.log(`  ${d.c.padEnd(22)} draw ${s(d.drawMs)}${d.repairMs.length ? ` + repairs ${d.repairMs.map(s).join(" +")}` : ""}  render ${s(d.renderMs)}`);
  }
}

function compare(rows, file) {
  const before = JSON.parse(readFileSync(file, "utf8")).rows.filter((r) => r.kind === "new");
  const after = rows.filter((r) => r.kind === "new");
  const line = (label, key) => {
    const a = median(before.map((r) => r[key]));
    const b = median(after.map((r) => r[key]));
    const change = a && b ? `${Math.round(((b - a) / a) * 100)}%` : "";
    console.log(`  ${label.padEnd(16)} ${s(a)} → ${s(b)}  ${change}`);
  };
  console.log(`\nCompared with ${file} (medians, new designs):`);
  line("Design", "specMs");
  line("First diagram", "firstDiagramMs");
  line("All diagrams", "totalMs");
  const q = (xs, k) => median(xs.map((r) => r[k]));
  console.log(`  ${"Coverage".padEnd(16)} ${pct(q(before, "coverage") ?? 0)} → ${pct(q(after, "coverage") ?? 0)}`);
  console.log(`  ${"Repairs/case".padEnd(16)} ${String(q(before, "repairs") ?? 0).padStart(6)} → ${String(q(after, "repairs") ?? 0).padStart(6)}`);
}

async function main() {
  const health = await fetch(`${URL_BASE}/api/health`).then((r) => r.json()).catch(() => null);
  if (!health) {
    console.error(`Can't reach ${URL_BASE}. Start the app first (npm run dev).`);
    process.exit(1);
  }
  console.log(`Benchmark against ${URL_BASE} · model ${health.model} · provider ${health.llmProvider} · ${RUNS} run(s) per case${DELAY_MS ? ` · ${DELAY_MS / 1000}s pause between requests` : ""}`);
  if (!health.ok) console.warn("Warning: /api/health is not ok:", JSON.stringify(health));

  const cases = CASES.filter((c) => !ONLY.length || ONLY.includes(c.id));
  const rows = [];
  for (let run = 1; run <= RUNS; run++) {
    for (const c of cases) {
      process.stdout.write(`  ${c.id} (run ${run}) … `);
      try {
        const first = await generate({ prompt: c.prompt, diagram_types: c.types });
        const r = summarize(c.id, "new", first);
        rows.push(r);
        console.log(`${s(r.totalMs).trim()}`);
        if (c.followUp && first.data.conversation_id) {
          await pause();
          process.stdout.write(`  ${c.id} follow-up (run ${run}) … `);
          const next = await generate({ prompt: c.followUp.prompt, diagram_types: c.followUp.types, conversation_id: first.data.conversation_id });
          const f = summarize(c.id, "follow-up", next);
          rows.push(f);
          console.log(`${s(f.totalMs).trim()}`);
        }
      } catch (err) {
        console.log(`failed: ${err.message}`);
      }
      await pause();
    }
  }

  table(rows);
  slowestDiagrams(rows);
  if (COMPARE) compare(rows, COMPARE);

  mkdirSync("bench-results", { recursive: true });
  const file = `bench-results/${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), url: URL_BASE, model: health.model, runs: RUNS, rows }, null, 2));
  console.log(`\nSaved ${file}`);
}

main();
