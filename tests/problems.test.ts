// What visitors, the log and Sentry get to read when something we depend on fails.
import { beforeEach, describe, expect, it, vi } from "vitest";

const sent = vi.hoisted(() => [] as { message: string }[]);
vi.mock("@sentry/node", () => ({ captureException: (e: Error) => sent.push(e), captureMessage: () => {} }));

import { startOnce } from "@/lib/http/once";
import { orUnavailable } from "@/lib/http/unavailable";
import { isRetryable } from "@/lib/jobs/worker";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";
import { TimeoutError, WastedCallError } from "@/lib/llm/provider";
import { resetProblems } from "@/lib/problems";
import { jobError } from "@/lib/repo/jobError";
import { scrubEvent, scrubText } from "@/lib/scrub";
import { recordCalls } from "@/lib/usage/cost";

const KEY = "sk-proj-abc123********wxyz";
const ask = { purpose: "spec", system: "", user: "", jsonSchema: {}, temperature: 0 } as JsonRequest;
const failWith = (err: Error) =>
  recordCalls({ name: "x", model: "m", generateJson: () => Promise.reject(err) } as LlmProvider, {})
    .llm.generateJson(ask)
    .then(() => { throw new Error("should fail"); }, (e: Error) => e);

beforeEach(() => {
  sent.length = 0;
  resetProblems();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("AI errors", () => {
  it.each([
    ["a bad key", Object.assign(new Error(`OpenAI error 401: Incorrect API key provided: ${KEY}`), { status: 401 }), /can't be reached/, 1, false],
    ["a limit", new Error("OpenAI rate limit or quota reached: OpenAI error 429: organization org-abcdef123"), /busy/, 1, true],
    ["no answer", new TimeoutError("OpenAI spec call timed out after 4000 ms"), /too long/, 1, true],
    ["a stopped answer", new WastedCallError("OpenAI spec call timed out after 4000 ms", 1, 1, true), /too long/, 1, true],
    ["a bad answer", new WastedCallError("OpenAI returned invalid JSON for the spec step.", 1, 1), /couldn't be used/, 0, false],
    ["a refusal", new WastedCallError("OpenAI refused the spec step: my private words", 1, 1), /declined/, 0, false],
  ])("%s: plain words for the visitor, the truth for us", async (_what, err, words, reports, retry) => {
    const shown = await failWith(err as Error);
    expect(shown.message).toMatch(words as RegExp);
    expect(shown.message).not.toMatch(/openai|sk-|org-|\d{3}/i);
    expect(sent).toHaveLength(reports as number);
    expect(JSON.stringify(sent.map((e) => e.message))).not.toMatch(/sk-proj|org-abc|private words/);
    expect(isRetryable(shown)).toBe(retry);
  });

  it("sends the same problem to Sentry once, not once per visitor", async () => {
    for (let i = 0; i < 5; i++) await failWith(new Error("OpenAI error 500: down"));
    expect(sent).toHaveLength(1);
  });
});

it("takes secrets out of logs and reports", () => {
  const link = "h0rCSvG7PBcMpSD8TyDCGcHgUB8TqEqv";
  const event = { request: { url: `https://schemata.co.in/s/${link}` }, breadcrumbs: [{ data: { to: `/s/${link}` } }], message: `${KEY} ana@x.test postgres://uml:pw12345@postgres:5432/x` };
  expect(JSON.stringify(scrubEvent(event))).not.toMatch(/h0rCS|sk-proj|ana@|pw12345/);
  expect(scrubText("GET /settings failed at /home/app/server.js:12")).toBe("GET /settings failed at /home/app/server.js:12");
});

it("tells visitors why a map failed without internal details", () => {
  expect(jobError("This repository is empty.")).toBe("This repository is empty.");
  expect(jobError("GitHub's rate limit is used up. Try again in a minute.")).toMatch(/GitHub is busy/);
  for (const e of ["connect ECONNREFUSED 172.18.0.5:5432", "permission denied for table repos", null]) expect(jobError(e)).toMatch(/didn't finish/);
});

it("answers in words when an endpoint breaks", async () => {
  const res = await orUnavailable(async () => { throw new Error("connect ECONNREFUSED 172.18.0.5:5432"); })();
  expect(res.status).toBe(503);
  expect(await res.text()).not.toContain("172.18");
  expect(sent).toHaveLength(1);
});

it("starts the same request once in 5 seconds, unless the first one has ended", () => {
  const done = startOnce("ana", { prompt: "a" }, 1000);
  expect(done).toBeTypeOf("function");
  expect(startOnce("ana", { prompt: "a" }, 1500)).toBeNull();
  expect(startOnce("bob", { prompt: "a" }, 1500)).not.toBeNull();
  expect(startOnce("ana", { prompt: "b" }, 1500)).not.toBeNull();
  done!();
  expect(startOnce("ana", { prompt: "a" }, 1600)).not.toBeNull();
  expect(startOnce("ana", { prompt: "a" }, 7000)).not.toBeNull();
});
