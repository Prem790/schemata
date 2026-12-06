#!/usr/bin/env node
/**
 * Correctness eval for component + sequence diagrams: runs prompts from different domains against a running app,
 * several times each, and checks what an architect would check, not just "it rendered".
 *
 *   npm run eval                          # every case (12 domains + ONDC), once each, against http://localhost:3000
 *   npm run eval -- --runs 1 --only ondc  # one case, once
 *   npm run eval -- --delay 10            # pause between requests (API quotas)
 *   EVAL_URL=http://localhost:3000 npm run eval
 *
 * The prompts are one-liners from many domains (like an interviewer would give), so passing them shows the pipeline
 * reasons generically instead of being tuned to one example. For each run it checks the architectural invariants
 * of that kind of system, the open design issues and the diagram rule issues. Across runs it reports consistency: how many components the runs share and whether the
 * chosen assumptions agree. Results and every diagram's PlantUML go to bench-results/eval-<timestamp>/ for manual review.
 */

import { mkdirSync, writeFileSync } from "node:fs";

const URL_BASE = (process.env.EVAL_URL || process.env.BENCH_URL || "http://localhost:3000").replace(/\/+$/, "");
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const RUNS = Math.max(1, Number(flag("runs", "1")) || 1);
const ONLY = flag("only", "")?.split(",").filter(Boolean) ?? [];
const DELAY_MS = Math.max(0, Number(flag("delay", "0")) || 0) * 1000;
const USER = process.env.BENCH_USER || "eval@uml-chat.local";
const TYPES = ["component", "sequence"];

// ---- helpers over the returned design ----
const steps = (spec) => spec.interactions.flatMap((i) => [...i.steps, ...(i.alternatives ?? []).flatMap((a) => a.steps)]);
const flowText = (spec) => JSON.stringify(spec.interactions).toLowerCase();
const all = (spec) => JSON.stringify(spec).toLowerCase();
const has = (re) => (s) => re.test(flowText(s));
const constraints = (spec) => spec.requirements?.constraints ?? [];
const flowsFor = (spec, id) => spec.interactions.filter((i) => (i.satisfies ?? []).includes(id));
const alternatives = (spec) => spec.interactions.flatMap((i) => i.alternatives ?? []);
const altMatching = (re) => (s) => alternatives(s).some((a) => re.test(`${a.condition} ${a.outcome}`));
const queues = (spec) => spec.dataStores.filter((d) => d.kind === "queue");
const usesAsyncWork = (s) => queues(s).length > 0 || steps(s).some((x) => x.async);
const timeConstraint = (re) => (s) => constraints(s).some((c) => re.test(`${c.budget} ${c.description}`) && c.stages.length >= 2);

/** Checks every design must pass, whatever the domain. */
const essentials = (s) => s.requirements?.essentials ?? [];
const primary = (s) => s.interactions.find((i) => i.kind === "primary") ?? s.interactions[0];
const participantsOf = (f) => new Set((f ? [...f.steps, ...(f.alternatives ?? []).flatMap((a) => a.steps)] : []).flatMap((x) => [x.from, x.to]));
const common = {
  "essentials listed and all used in a flow": (s) => {
    // Loose match ("Customers" vs "Customer"), like the app's own name matching.
    const loose = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(es|s)$/, "");
    const used = new Set(steps(s).flatMap((x) => [loose(x.from), loose(x.to)]));
    return essentials(s).length > 0 && essentials(s).every((e) => used.has(loose(e)));
  },
  "architecture level: at most 10 components": (s) => s.components.length <= 10,
  "at most 3 flows": (s) => s.interactions.length <= 3,
  "main scenario readable: at most 10 participants": (s) => participantsOf(primary(s)).size <= 10,
  "constraints have start, end and breach handling": (s) => constraints(s).every((c) => c.startsAt && c.endsAt && c.onBreach),
  "the main flow has a failure outcome": (s) => (primary(s)?.alternatives ?? []).length > 0,
  "queues have a producer and a consumer": (s) =>
    queues(s).every((q) => steps(s).some((x) => x.to === q.name) && steps(s).some((x) => x.from === q.name)),
  "money can be given back": (s) => !/\b(capture|charge|debit|pay)\b/.test(flowText(s)) || /refund|release|void|revers|compensat|cancel/.test(flowText(s)),
};

/**
 * One-line prompts from different domains, like an interviewer would give. The checks are architectural invariants
 * a principal architect expects for that kind of system, never specific component names.
 */
const CASES = [
  {
    id: "cab",
    prompt: "Build a cab-booking platform where customers can request rides, drivers can accept them, and customers can track the ride until completion.",
    checks: {
      "a driver is found or assigned": has(/assign|match|nearest|find driver|offer ride|dispatch/),
      "the trip reaches completion": has(/complet/),
      "no-driver or rejection has an outcome": altMatching(/no driver|unavailable|timeout|timed out|reject|declin/),
    },
  },
  {
    id: "doctor",
    prompt: "Build a doctor appointment platform where patients can find doctors, book available time slots, and receive confirmation.",
    checks: {
      "available slots are shown before booking": (s) => steps(s).some((x) => /slot/i.test(x.message) && /(list|show|get|fetch|available|view)/i.test(x.message)),
      "a taken slot has an outcome (atomic reserve)": altMatching(/taken|already|unavailable|booked|conflict/),
    },
  },
  {
    id: "docs",
    prompt: "Build a platform where users upload documents, the system extracts information from them, and users can track processing status and download the results.",
    checks: {
      "processing is asynchronous": usesAsyncWork,
      "files go to an object store": (s) => s.dataStores.some((d) => d.kind === "object-store"),
      "extraction failure has an outcome": altMatching(/fail|error|unsupported|corrupt|unreadable/),
    },
  },
  {
    id: "movie",
    prompt: "Build an online movie-ticket booking platform where users choose a show and seats, pay, and receive a confirmed ticket.",
    checks: {
      "seats are held first": has(/hold|reserv|lock/),
      "payment failure releases the seats": (s) => alternatives(s).some((a) => /pay/i.test(a.condition) && /release/i.test(JSON.stringify(a.steps))),
      "a confirmed ticket is issued": has(/ticket/),
    },
  },
  {
    id: "shortener",
    prompt: "Build a URL shortener.",
    checks: {
      "short codes are unique (collision handled)": has(/collision|unique|already exists|taken|conflict/),
      "redirect is a read path (cache or lookup)": has(/redirect|resolve|lookup/),
    },
  },
  {
    id: "food",
    prompt: "Build a food-delivery platform promising delivery within 30 minutes.",
    checks: {
      "30 minutes split into phases": timeConstraint(/30/),
      "restaurant can reject": altMatching(/reject|declin|unavailable/),
      "rider assignment has a source and a no-rider path": (s) => has(/rider|courier|driver|partner/)(s) && altMatching(/no (rider|courier|driver|partner)|unavailable|not found|timeout|timed out/)(s),
    },
  },
  {
    id: "ride",
    prompt: "Build a ride-hailing app where a driver arrives within five minutes.",
    checks: {
      "arrival covers matching plus travel": (s) => constraints(s).some((c) => c.stages.length >= 2 && /5|five/.test(c.budget)),
      "driver locations have a source": (s) => steps(s).some((x) => /location/i.test(x.message) && /driver/i.test(x.from)),
      "no driver found has an outcome": altMatching(/no driver|unavailable|not found|timeout|timed out/),
    },
  },
  {
    id: "transfer",
    prompt: "Build a bank-transfer system with no duplicate transfers.",
    checks: {
      "idempotency on retries": (s) => /idempoten|duplicate|dedup|request id|unique/.test(all(s)),
      "debit and credit are compensated on failure": has(/revers|compensat|rollback|refund|release/),
      "a ledger records money": (s) => /ledger|journal|transaction log/.test(all(s)),
    },
  },
  {
    id: "seats",
    prompt: "Build a ticket-booking platform where the same seat cannot be sold twice.",
    checks: {
      "temporary hold or lock exists": has(/hold|reserv|lock/),
      "concurrent conflict is handled": altMatching(/taken|already|conflict|unavailable|held/),
      "payment failure releases the seat": has(/release|expire/),
    },
  },
  {
    id: "editor",
    prompt: "Build a collaborative document editor.",
    checks: {
      "concurrent edits are merged": (s) => /crdt|operational transform|\bot\b|merge|conflict/.test(all(s)),
      "changes reach other users in real time": has(/broadcast|push|websocket|subscribe|real.?time|sync/),
    },
  },
  {
    id: "video",
    prompt: "Build a video-upload and transcoding platform.",
    checks: {
      "transcoding is asynchronous": usesAsyncWork,
      "files go to an object store": (s) => s.dataStores.some((d) => d.kind === "object-store"),
      "transcoding failure has an outcome": altMatching(/fail|error|retry|corrupt|unsupported/),
    },
  },
  {
    id: "iot",
    prompt: "Build an IoT monitoring platform that alerts operators within one minute.",
    checks: {
      "one-minute alert split into phases": timeConstraint(/1|one|60/),
      "ingestion is asynchronous": usesAsyncWork,
      "alert delivery failure or escalation exists": altMatching(/fail|escalat|unacknowledged|no ack|timeout|retry/),
    },
  },
  {
    id: "clinic",
    prompt: "Build a hospital appointment and prescription platform.",
    checks: {
      "no double booking of a slot": has(/conflict|already booked|taken|unavailable|lock|hold/),
      "access to medical data is controlled": (s) => /authori|permission|consent|role|access/.test(all(s)),
    },
  },
  {
    id: "compliance",
    prompt: "Build a document-compliance system that compares new regulations with existing controls.",
    checks: {
      "the existing controls are read in a flow": (s) => steps(s).some((x) => /control|existing|polic|register/i.test(x.to)),
      "new regulations are ingested": has(/ingest|fetch|upload|import|pull/),
    },
  },
  {
    id: "marketplace",
    prompt: "Build an e-commerce marketplace with multiple sellers.",
    checks: {
      "orders are split or routed per seller": has(/seller/),
      "seller rejection or stock-out has an outcome": altMatching(/reject|out of stock|stock|unavailable|cancel/),
      "payments to sellers are handled": (s) => /payout|settle|split|commission/.test(all(s)),
    },
  },
  {
    id: "incident",
    prompt: "Build an incident-response system with escalation.",
    checks: {
      "acknowledgement deadline is a constraint": (s) => constraints(s).length > 0,
      "unacknowledged incidents escalate": (s) => /escalat/.test(flowText(s)) && alternatives(s).length > 0,
      "deadlines are checked on a schedule or timer": (s) => s.components.some((c) => c.kind === "scheduler" || c.kind === "worker"),
    },
  },
  {
    id: "ondc",
    prompt: "Trying to build a delivery platform for food and clothes within 30 minutes in Bangalore on ONDC",
    checks: {
      "30 minutes split into phases": timeConstraint(/30/),
      "merchant/seller and delivery partner both take part": (s) => has(/seller|merchant/)(s) && has(/deliver|logistic|rider|courier/)(s),
      "a catalog/search part and a cache exist": (s) => /catalog|search/.test(all(s)) && s.dataStores.some((d) => d.kind === "cache"),
      "network results come back as async callbacks": (s) => steps(s).some((x) => x.async && s.externalSystems.some((e) => e.name === x.from)),
    },
  },
];

// ---- API ----
let authHeaders;
async function auth() {
  if (authHeaders) return authHeaders;
  if (process.env.API_TOKEN) return (authHeaders = { Authorization: `Bearer ${process.env.API_TOKEN}` });
  const res = await fetch(`${URL_BASE}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: USER, name: "Eval" }),
  });
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  if (!res.ok || !cookie) throw new Error(`Could not sign in as ${USER} (HTTP ${res.status}). Set API_TOKEN in .env.`);
  console.warn("No API_TOKEN set: the normal usage limits apply.");
  return (authHeaders = { Cookie: cookie });
}

async function generate(prompt) {
  const t = Date.now();
  const res = await fetch(`${URL_BASE}/api/generate?stream=false`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await auth()) },
    body: JSON.stringify({ prompt, diagram_types: TYPES, user_email: USER }),
    signal: AbortSignal.timeout(600_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  return { data, ms: Date.now() - t };
}

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function jaccard(a, b) {
  const A = new Set(a.map(squash));
  const B = new Set(b.map(squash));
  const inter = [...A].filter((x) => B.has(x)).length;
  return A.size + B.size ? inter / (A.size + B.size - inter) : 1;
}

// ---- run ----
const dir = `bench-results/eval-${new Date().toISOString().replace(/[:.]/g, "-")}`;
mkdirSync(dir, { recursive: true });
const report = [];
for (const c of CASES.filter((x) => !ONLY.length || ONLY.includes(x.id))) {
  const runs = [];
  for (let r = 1; r <= RUNS; r++) {
    process.stdout.write(`${c.id} run ${r}/${RUNS}… `);
    try {
      const { data, ms } = await generate(c.prompt);
      const spec = data.spec;
      const checks = Object.entries({ ...common, ...c.checks }).map(([name, fn]) => {
        let ok = false;
        try {
          ok = !!spec && !!fn(spec);
        } catch {}
        return { name, ok };
      });
      const diagramIssues = (data.diagrams ?? []).flatMap((d) => [...(d.issues ?? []), ...(d.missing ?? []).map((m) => `missing ${m}`)]);
      const high = (data.review?.open ?? []).filter((i) => i.severity === "high").length;
      for (const d of data.diagrams ?? []) if (d.plantuml) writeFileSync(`${dir}/${c.id}-run${r}-${d.type}.puml`, d.plantuml);
      runs.push({
        ms,
        status: data.status,
        checks,
        passed: checks.filter((x) => x.ok).length,
        designIssues: data.design_issues ?? [],
        highOpen: high,
        diagramIssues,
        components: spec?.components.map((x) => x.name) ?? [],
        status: data.design_status ?? null,
        assumptions: (spec?.requirements?.assumptions ?? []).map((x) => `${x.statement} (${x.impact}): ${x.reason}`),
        constraints: (spec?.requirements?.constraints ?? []).map((x) => `${x.id} ${x.budget}: ${x.startsAt} → ${x.endsAt}`),
      });
      console.log(`${(ms / 1000).toFixed(0)} s, ${runs.at(-1).passed}/${checks.length} checks, ${high} high issues open`);
    } catch (err) {
      runs.push({ error: err.message });
      console.log(`failed: ${err.message}`);
    }
    if (DELAY_MS) await new Promise((res) => setTimeout(res, DELAY_MS));
  }
  const good = runs.filter((x) => !x.error);
  const pairs = [];
  for (let i = 0; i < good.length; i++) for (let j = i + 1; j < good.length; j++) pairs.push(jaccard(good[i].components, good[j].components));
  report.push({ id: c.id, prompt: c.prompt, runs, componentOverlap: pairs.length ? pairs.reduce((a, b) => a + b, 0) / pairs.length : null });
}

console.log("\nCase     Runs  Checks passed (per run)      High open  Diagram issues  Component overlap");
for (const r of report) {
  const good = r.runs.filter((x) => !x.error);
  const per = good.map((x) => `${x.passed}/${x.checks.length}`).join(" ");
  console.log(
    `${r.id.padEnd(8)} ${String(good.length).padEnd(5)} ${per.padEnd(28)} ${String(good.reduce((n, x) => n + x.highOpen, 0)).padEnd(10)} ${String(good.reduce((n, x) => n + x.diagramIssues.length, 0)).padEnd(15)} ${r.componentOverlap == null ? "—" : `${Math.round(r.componentOverlap * 100)}%`}`,
  );
  for (const x of good) for (const ch of x.checks.filter((y) => !y.ok)) console.log(`         ✗ ${ch.name}`);
}
writeFileSync(`${dir}/report.json`, JSON.stringify(report, null, 2));
console.log(`\nSaved ${dir}/report.json and every diagram's PlantUML for review.`);
