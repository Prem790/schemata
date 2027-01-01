import type { DiagramResult, GenerationEvent } from "@/lib/generation/orchestrator";
import type { ParentContext } from "@/lib/generation/update";
import type { DiagramType } from "@/lib/uml/types";
import { sign, verifySignature } from "./sign";

/**
 * A guest's chat, kept by the browser (guests have nothing saved on our server).
 *
 * After each guest generation the server returns the whole chat so far as a signed token. The browser sends it back
 * with a follow-up (so the design can be updated) and, after signing in, to save the chat to the new account.
 * The signature proves every prompt, design and diagram in it came from our server, so a token can't be edited
 * to inject made-up content. A token is bound to the guest's cookie and expires after a week.
 */

export const GUEST_MAX_DIAGRAMS = 4;
/** Upper bound on a token's size (a chat of a few designs with their SVGs is far below this). */
export const MAX_STATE_CHARS = 3_000_000;
/** The largest request that carries a token: escaping its quotes, and letters that take several bytes, make it bigger. */
export const MAX_STATE_BYTES = 8_000_000;
const MAX_VERSIONS = 12;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const PURPOSE = "guest-state";

type SpecData = Extract<GenerationEvent, { event: "spec" }>["data"];
/** A diagram as the guest saw it. The model's raw attempts are left out to keep the token small. */
export type GuestDiagram = Omit<DiagramResult, "attempts">;

export type GuestVersion = {
  id: string;
  versionNo: number;
  prompt: string;
  types: DiagramType[];
  /** Original request plus every change so far (what an update builds on). */
  effectivePrompt: string;
  status: "completed" | "partial" | "failed";
  spec: SpecData | null;
  answer: string | null;
  diagrams: GuestDiagram[];
  error: string | null;
  model: string | null;
  timings: Record<string, number> | null;
  totalMs: number | null;
};

export type GuestState = { v: 1; guestId: string; issuedAt: number; versions: GuestVersion[] };

/** Token format: "<signature>.<json>" (the signature is base64url, so it never contains a dot). */
export function encodeGuestState(state: GuestState): string {
  const json = JSON.stringify(state);
  return `${sign(PURPOSE, json)}.${json}`;
}

/** The chat in a token, or null if it was altered, belongs to another browser, is too old or too large. */
export function decodeGuestState(token: string, guestId: string, now = Date.now()): GuestState | null {
  if (token.length > MAX_STATE_CHARS) return null;
  const dot = token.indexOf(".");
  if (dot < 1) return null;
  const json = token.slice(dot + 1);
  if (!verifySignature(PURPOSE, json, token.slice(0, dot))) return null;
  let state: GuestState;
  try {
    state = JSON.parse(json) as GuestState;
  } catch {
    return null;
  }
  if (state?.v !== 1 || state.guestId !== guestId || !Array.isArray(state.versions)) return null;
  if (state.versions.length > MAX_VERSIONS || !(now - state.issuedAt < MAX_AGE_MS)) return null;
  return state;
}

/**
 * The design lines a follow-up can build on: for each line, its latest version that has a design.
 * Same rules as store.getDesignLines for saved chats.
 */
export function guestDesignLines(state: GuestState): ParentContext[] {
  const latest = new Map<number, GuestVersion>();
  for (const v of state.versions) {
    if (!v.spec || v.answer) continue;
    const seen = latest.get(v.spec.lineNo);
    if (!seen || v.versionNo > seen.versionNo) latest.set(v.spec.lineNo, v);
  }
  return [...latest.values()]
    .sort((a, b) => a.spec!.lineNo - b.spec!.lineNo)
    .map((v) => ({
      versionId: v.id,
      versionNo: v.versionNo,
      lineNo: v.spec!.lineNo,
      effectivePrompt: v.effectivePrompt,
      spec: v.spec!.spec,
      diagrams: v.diagrams.map((d) => ({
        id: d.id,
        type: d.type,
        status: d.status,
        plantuml: d.plantuml,
        svg: d.svg,
        required: d.required,
        missing: d.missing,
        issues: d.issues,
        mode: d.mode,
        sourceDiagramId: d.sourceDiagramId,
        explanation: d.explanation,
      })),
    }));
}

/** The request history of the latest message, for a follow-up when no earlier message produced a design. */
export function lastGuestPrompt(state: GuestState): string | null {
  return state.versions.at(-1)?.effectivePrompt ?? null;
}

/** Builds one guest version from the generation's events, the way the recorder saves a signed-in user's version. */
export function createGuestCollector(base: { id: string; versionNo: number; prompt: string; types: DiagramType[]; effectivePrompt: string }) {
  const version: GuestVersion = {
    ...base,
    status: "failed",
    spec: null,
    answer: null,
    diagrams: [],
    error: null,
    model: null,
    timings: null,
    totalMs: null,
  };
  return {
    record(e: GenerationEvent) {
      switch (e.event) {
        case "spec":
          version.spec = e.data;
          version.effectivePrompt = e.data.effectivePrompt;
          break;
        case "diagram_completed":
        case "diagram_failed": {
          const { attempts: _attempts, ...diagram } = e.data;
          version.diagrams.push(diagram);
          break;
        }
        case "answer":
          version.answer = e.data.text;
          break;
        case "error":
          version.error = e.data.message;
          break;
        case "done":
          version.status = e.data.status;
          version.model = e.data.breakdown?.models.join(", ") || null;
          version.timings = e.data.timings;
          version.totalMs = e.data.totalMs;
          break;
      }
    },
    version: () => version,
  };
}
