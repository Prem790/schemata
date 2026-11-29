#!/usr/bin/env node
/**
 * Checks that the Gemini key works and has quota left, for the main and fallback models, with one tiny request each.
 *
 *   npm run check-key
 *
 * Reads GEMINI_API_KEY, GEMINI_MODEL and GEMINI_FALLBACK_MODEL from .env (variables already set in the shell win).
 * Prints, per model: OK with response time, or why it failed (quota used up and which limit, model not available,
 * key invalid). Never prints the key. Each check costs one very small request.
 */

import { GoogleGenAI } from "@google/genai";

// LLM_PROVIDER=openai: check the OpenAI key and model instead (one tiny request; never prints the key).
if (process.env.LLM_PROVIDER === "openai" && process.argv[1]?.endsWith("check-key.mjs")) {
  const okey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || "gpt-5.4-mini";
  if (!okey) {
    console.error("OPENAI_API_KEY is not set. Put it in .env (never commit .env).");
    process.exit(1);
  }
  console.log(`Checking OpenAI key ****${okey.slice(-4)} on ${model}…\n`);
  const t = Date.now();
  const res = await fetch(`${(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${okey}` },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with the word OK." }] }),
  }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: e.message } }) }));
  const body = await res.json().catch(() => ({}));
  if (res.ok) {
    console.log(`  ✓ ${model.padEnd(28)} OK  (${((Date.now() - t) / 1000).toFixed(1)}s)\n\nReady.`);
    process.exit(0);
  }
  const msg = body?.error?.message ?? "";
  const why =
    res.status === 401 ? "KEY INVALID or revoked." :
    res.status === 404 ? `MODEL NOT AVAILABLE for this key (${msg}). Check OPENAI_MODEL.` :
    res.status === 429 ? `QUOTA OR RATE LIMIT: ${msg}` :
    res.status >= 500 ? `OPENAI OVERLOADED (${res.status}): temporary.` :
    res.status === 0 ? `COULD NOT REACH OPENAI: ${msg}` : `ERROR ${res.status}: ${msg}`;
  console.log(`  ✗ ${model.padEnd(28)} ${why}`);
  process.exit(1);
}

const key = process.env.GEMINI_API_KEY;
if (!key && process.argv[1]?.endsWith("check-key.mjs")) {
  console.error("GEMINI_API_KEY is not set. Put it in .env (never commit .env).");
  process.exit(1);
}
const models = [...new Set([process.env.GEMINI_MODEL || "gemini-3.8-flash", process.env.GEMINI_FALLBACK_MODEL].filter(Boolean))];
const client = new GoogleGenAI({ apiKey: key || "unset" });

/** Pull status, message, which quota was hit and the suggested wait out of the SDK's error. */
function explain(err) {
  const raw = String(err?.message ?? err);
  let body = null;
  try {
    body = JSON.parse(raw.slice(raw.indexOf("{")));
  } catch {}
  const e = body?.error ?? {};
  const details = Array.isArray(e.details) ? e.details : [];
  const violations = details.flatMap((d) => d.violations ?? []);
  const quota = violations.map((v) => v.quotaId || v.quotaMetric).filter(Boolean);
  const retry = details.find((d) => d.retryDelay)?.retryDelay;
  return { status: e.code ?? err?.status, message: e.message ?? raw, quota, retry };
}

function verdict({ status, message, quota, retry }) {
  if (status === 429) {
    const daily = quota.some((q) => /PerDay/i.test(q));
    const which = quota.length ? ` (limit: ${quota.join(", ")})` : "";
    const when = daily ? "Daily limit: resets once a day." : retry ? `Per-minute limit: try again in ~${retry}.` : "Usually a per-minute or daily limit.";
    return `QUOTA USED UP${which}. ${when}`;
  }
  if (status === 503 || status === 500 || status === 504)
    return `MODEL OVERLOADED (${status}): temporary on Google's side, usually clears within minutes or hours. Your key and quota are fine.`;
  if (status === 404) return `MODEL NOT AVAILABLE for this key: ${message}`;
  if (status === 400 && /api key/i.test(message)) return "KEY INVALID: check you copied the whole key.";
  if (status === 401 || status === 403) return `KEY NOT ALLOWED (${status}): ${message}`;
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(message)) return "COULD NOT REACH GOOGLE: check your internet connection.";
  return `ERROR ${status ?? ""}: ${message}`.trim();
}

export { explain, verdict };

if (process.argv[1]?.endsWith("check-key.mjs")) {
  console.log(`Checking Gemini key ****${key.slice(-4)} on ${models.length} model(s)…\n`);
  const ok = [];
  for (const [i, model] of models.entries()) {
    const t = Date.now();
    try {
      await client.models.generateContent({ model, contents: "Reply with the single word OK.", config: { maxOutputTokens: 16, temperature: 0 } });
      console.log(`  ✓ ${model.padEnd(28)} OK  (${((Date.now() - t) / 1000).toFixed(1)}s)  ${i === 0 ? "main" : "fallback"}`);
      ok.push(i);
    } catch (err) {
      console.log(`  ✗ ${model.padEnd(28)} ${verdict(explain(err))}  ${i === 0 ? "main" : "fallback"}`);
    }
  }
  console.log(
    ok.includes(0)
      ? "\nReady: the main model answers."
      : ok.length
        ? "\nThe main model isn't usable right now; the app will use the fallback, which works."
        : "\nNone of the configured models work with this key right now. See the reasons above.",
  );
  process.exit(ok.includes(0) ? 0 : ok.length ? 0 : 1);
}
