"use client";

import { visitorHeaders } from "@/lib/analytics/client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DiagramResult } from "@/lib/generation/orchestrator";
import type { DesignSpec } from "@/lib/schemas";
import type { ConversationDetail, StoredVersion } from "@/lib/db/store";
import type { Breakdown } from "@/lib/generation/timing";
import type { DiagramType } from "@/lib/uml/types";

export type CardState = {
  id: string;
  type: DiagramType;
  phase: "waiting" | "generating" | "repairing" | "done" | "failed";
  repairAttempt?: number;
  repairReason?: "syntax" | "quality";
  lastError?: string;
  result?: DiagramResult;
};

export type StreamState = {
  running: boolean;
  error: string | null;
  /** The error is a usage limit or sign-in prompt, not a failure: shown as a friendly note. */
  limited?: boolean;
  spec: DesignSpec | null;
  specMs: number | null;
  specIssues: string[];
  /** Architect review of this design (live generations only): rounds allowed and problems still open. */
  review?: { rounds: number; open: { severity: string; problem: string; fix: string }[] };
  designStatus?: "validated" | "warnings" | "open_problems" | "checked";
  specFixed: boolean;
  specAutoAdded: string[];
  model: string | null;
  cards: CardState[];
  done: { status: string; totalMs: number; timings: Record<string, number>; breakdown?: Breakdown } | null;
  /** Non-fatal messages, e.g. "this chat couldn't be saved". */
  notices: string[];
  /** Live label for the design step (requirements, design, review round…); cleared when the design arrives. */
  stage?: string;
  /** For an update of an earlier version: which one, what changed, and how each diagram is handled. */
  parentVersionNo: number | null;
  specChanges: string[];
  plan: { type: DiagramType; mode: "new" | "update" | "reuse"; reason?: string }[];
  relation: "new" | "update" | "new_system" | "question";
  /** A follow-up that was only a question: the text answer (no diagrams are drawn). */
  answer: string | null;
};

/** One prompt and everything generated for it. */
export type Turn = {
  id: string;
  /** Version number within the saved conversation (1, 2, ...); missing when not saved. */
  versionNo?: number;
  /** The saved version's id (for exports and share links); missing when not saved. */
  versionId?: string;
  prompt: string;
  types: DiagramType[];
  startedAt: number;
  stream: StreamState;
  /** Opened while the server was still working on it (e.g. after the phone put the tab to sleep): polled until done. */
  resumed?: boolean;
};

/** A generation still "running" after this long is treated as stopped (matches the server's stuck-job cutoff). */
const STILL_RUNNING_MS = 10 * 60_000;
const POLL_MS = 4000;

const emptyStream = (): StreamState => ({
  running: true,
  error: null,
  spec: null,
  specMs: null,
  specIssues: [],
  specFixed: false,
  specAutoAdded: [],
  model: null,
  cards: [],
  done: null,
  notices: [],
  parentVersionNo: null,
  specChanges: [],
  plan: [],
  relation: "new",
  answer: null,
});

/** Applies one SSE event from /api/generate to a turn's stream state. */
function reduce(s: StreamState, event: string, data: any): StreamState {
  const card = (id: string, patch: Partial<CardState>) => ({
    ...s,
    cards: s.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)),
  });
  switch (event) {
    case "started":
      return { ...s, model: data.model, parentVersionNo: data.parentVersionNo ?? null, cards: data.diagrams.map((d: { id: string; type: DiagramType }) => ({ ...d, phase: "waiting" })) };
    case "spec":
      return {
        ...s,
        spec: data.spec,
        specMs: data.ms,
        specIssues: data.issues ?? [],
        review: data.review,
        designStatus: data.designStatus,
        specFixed: !!data.fixed,
        specAutoAdded: data.autoAdded ?? [],
        specChanges: data.changes ?? [],
        plan: data.plan ?? [],
        relation: data.relation ?? "new",
        // An update may build on an earlier design line, not the previous message: show the version it used.
        parentVersionNo: data.relation === "update" ? (data.parentVersionNo ?? s.parentVersionNo) : s.parentVersionNo,
      };
    case "diagram_started":
      return card(data.id, { phase: "generating" });
    case "diagram_repairing":
      return card(data.id, { phase: "repairing", repairAttempt: data.attempt, repairReason: data.reason, lastError: data.error });
    case "diagram_completed":
      return card(data.id, { phase: "done", result: data });
    case "diagram_failed":
      return card(data.id, { phase: "failed", result: data });
    case "error":
      return { ...s, error: data.message };
    case "answer":
      return { ...s, answer: data.text, relation: "question", parentVersionNo: data.parentVersionNo, cards: [] };
    case "notice":
      return { ...s, notices: [...s.notices, data.message] };
    case "progress":
      return { ...s, stage: data.message };
    case "done":
      return { ...finish(s, "Not generated because an earlier step failed."), done: data };
    default:
      return s;
  }
}

/** Ends a turn: anything still pending is marked failed with the given reason. */
function finish(s: StreamState, reason: string): StreamState {
  return {
    ...s,
    running: false,
    cards: s.cards.map((c) => (c.phase === "done" || c.phase === "failed" ? c : { ...c, phase: "failed", lastError: reason })),
  };
}

/** Codes that mean a guest has to sign in to go on (free designs used up). */
const GUEST_SIGN_IN_CODES = new Set(["guest_daily", "guest_ip_daily", "not_signed_in"]);

type ChatOptions = {
  onSaved?: (conversationId: string) => void;
  /**
   * Guest mode (no account): each request carries a bot-check token and the chat so far (the signed token the server
   * returned last time), and nothing is saved on the server.
   */
  guest?: boolean;
  /** Guests: a fresh Cloudflare Turnstile token for each request. */
  getBotToken?: () => Promise<string | undefined>;
  /** Guests: the server returned the updated chat token and how many free designs are left. */
  onGuestState?: (s: { token: string; remaining: number | null }) => void;
  /** Guests: the free designs are used up; this prompt should run after signing in. */
  onSignInNeeded?: (p: { prompt: string; types: DiagramType[] }) => void;
};

/** A chat: a list of turns, each streamed from POST /api/generate, optionally saved as a conversation. */
export function useChat({ onSaved, guest = false, getBotToken, onGuestState, onSignInNeeded }: ChatOptions = {}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);
  const conversationRef = useRef<string | null>(null);
  /** Counts what was asked for last, so a slow design can't replace one opened after it. */
  const askedRef = useRef(0);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const guestRef = useRef({ guest, getBotToken, onGuestState, onSignInNeeded });
  guestRef.current = { guest, getBotToken, onGuestState, onSignInNeeded };
  /** Guests: the signed chat token from the last answer (sent back with a follow-up). */
  const guestTokenRef = useRef<string | null>(null);

  const setConversation = (id: string | null) => {
    conversationRef.current = id;
    setConversationId(id);
  };

  const updateTurn = (id: string, fn: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? fn(t) : t)));
  const update = (id: string, fn: (s: StreamState) => StreamState) => updateTurn(id, (t) => ({ ...t, stream: fn(t.stream) }));

  const send = useCallback(async (prompt: string, types: DiagramType[]) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    streamingRef.current = true;
    const id = crypto.randomUUID();
    const g = guestRef.current;
    setTurns((ts) => [
      ...ts,
      { id, prompt, types, startedAt: Date.now(), stream: { ...emptyStream(), stage: g.guest ? "Checking you're not a bot…" : undefined } },
    ]);

    try {
      const request = async () => {
        const guestFields = g.guest
          ? { turnstile_token: await g.getBotToken?.(), ...(guestTokenRef.current ? { guest_state: guestTokenRef.current } : {}) }
          : {};
        return fetch("/api/generate", {
          method: "POST",
          headers: { ...visitorHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            diagram_types: types,
            ...(conversationRef.current ? { conversation_id: conversationRef.current } : {}),
            ...guestFields,
          }),
          signal: controller.signal,
        });
      };
      let res = await request();
      // Guests: if the bot check failed (e.g. a token that went stale), try once more with a fresh one.
      if (g.guest && res.status === 403) {
        const err = await res.clone().json().catch(() => null);
        if (err?.error?.code === "bot_check_failed") res = await request();
      }
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => null);
        update(id, (s) => ({ ...finish(s, "Request failed."), stage: undefined, error: err?.error?.message ?? `Request failed (${res.status})`, limited: res.status === 429 || res.status === 401 }));
        if (g.guest && GUEST_SIGN_IN_CODES.has(err?.error?.code)) g.onSignInNeeded?.({ prompt, types });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const chunk = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const event = /^event: (.*)$/m.exec(chunk)?.[1];
          const data = /^data: (.*)$/m.exec(chunk)?.[1];
          if (!event || !data) continue;
          const parsed = JSON.parse(data);
          if (event === "guest_state") {
            guestTokenRef.current = parsed.token;
            guestRef.current.onGuestState?.(parsed);
          } else if (event === "conversation") {
            setConversation(parsed.conversationId);
            updateTurn(id, (t) => ({ ...t, versionNo: parsed.versionNo, versionId: parsed.versionId }));
            onSavedRef.current?.(parsed.conversationId);
          } else {
            update(id, (s) => reduce(s, event, parsed));
            if (event === "done" && conversationRef.current) onSavedRef.current?.(conversationRef.current);
            // The chat is renamed after the designed system as soon as the spec is saved; refresh shortly after.
            if (event === "spec" && conversationRef.current) {
              const cid = conversationRef.current;
              setTimeout(() => onSavedRef.current?.(cid), 1500);
            }
          }
        }
      }
      update(id, (s) => (s.running ? finish(s, "The connection closed before this diagram finished.") : s));
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        update(id, (s) => finish(s, "Stopped."));
        return;
      }
      update(id, (s) => ({ ...finish(s, "Request failed."), error: (err as Error).message }));
    } finally {
      if (abortRef.current === controller) streamingRef.current = false;
    }
  }, []);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    askedRef.current++;
    setLoading(false);
    setTurns([]);
    setConversation(null);
    guestTokenRef.current = null;
  }, []);

  /** Guests: puts back a chat kept in this tab (after a reload). Anything that was mid-generation is marked stopped. */
  const restore = useCallback((saved: Turn[], token: string | null) => {
    setTurns(
      saved.map((t) =>
        t.stream.running
          ? { ...t, stream: { ...finish(t.stream, "Stopped when the page was reloaded."), stage: undefined, error: t.stream.error ?? "This design stopped when the page was reloaded." } }
          : t,
      ),
    );
    guestTokenRef.current = token;
  }, []);
  const guestToken = useCallback(() => guestTokenRef.current, []);

  /** Opens a saved conversation. Returns its turns, null if it couldn't be loaded, or undefined if something else was opened meanwhile. */
  const load = useCallback(async (conversationId: string): Promise<Turn[] | null | undefined> => {
    abortRef.current?.abort();
    const asked = ++askedRef.current;
    const stale = () => asked !== askedRef.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/conversations/${conversationId}`);
      if (!res.ok) return stale() ? undefined : null;
      const { conversation } = (await res.json()) as { conversation: ConversationDetail };
      if (stale()) return undefined;
      const loaded = conversation.versions.map(versionToTurn);
      setTurns(loaded);
      setConversation(conversation.id);
      return loaded;
    } catch {
      return stale() ? undefined : null;
    } finally {
      if (!stale()) setLoading(false);
    }
  }, []);

  // A generation that is still running on the server (we reconnected after the tab slept, or switched chats):
  // re-read the chat every few seconds until it finishes, so the result shows up without a manual refresh.
  const waitingOnServer = !!conversationId && turns.some((t) => t.resumed && t.stream.running);
  useEffect(() => {
    if (!waitingOnServer || !conversationId) return;
    const timer = setInterval(async () => {
      if (streamingRef.current) return;
      try {
        const res = await fetch(`/api/conversations/${conversationId}`);
        if (!res.ok) return;
        const { conversation } = (await res.json()) as { conversation: ConversationDetail };
        if (conversationRef.current !== conversation.id || streamingRef.current) return;
        const next = conversation.versions.map(versionToTurn);
        setTurns(next);
        if (!next.some((t) => t.stream.running)) onSavedRef.current?.(conversation.id); // refresh the sidebar title
      } catch {
        /* try again on the next tick */
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waitingOnServer, conversationId]);

  const running = turns.some((t) => t.stream.running);
  return { turns, running, loading, conversationId, send, stop, reset, load, restore, guestToken };
}

/** Rebuilds a finished turn from a saved version, so old chats look exactly as they did. */
function versionToTurn(v: StoredVersion): Turn {
  const byType = new Map(v.diagrams.map((d) => [d.type, d]));
  const unfinished = v.status === "running";
  const stillRunning = unfinished && Date.now() - new Date(v.createdAt).getTime() < STILL_RUNNING_MS;
  const interrupted = unfinished && !stillRunning;
  return {
    id: v.id,
    versionNo: v.versionNo,
    versionId: v.id,
    prompt: v.prompt,
    types: v.diagramTypes,
    startedAt: new Date(v.createdAt).getTime(),
    resumed: stillRunning,
    stream: {
      running: stillRunning,
      error: v.error ?? (interrupted && !v.diagrams.length ? "This generation stopped before it finished." : null),
      spec: v.spec,
      specMs: v.specMs,
      specIssues: v.specIssues,
      specFixed: v.specFixed,
      specAutoAdded: v.specAutoAdded,
      model: v.model,
      notices: stillRunning ? ["Still generating on the server. This updates by itself when it's done."] : [],
      parentVersionNo: v.relation === "update" ? (v.parentVersionNo ?? v.versionNo - 1) : v.relation === "new_system" ? v.versionNo - 1 : null,
      relation: v.relation ?? "new",
      answer: v.answer ?? null,
      specChanges: v.changes ?? [],
      plan: v.plan ?? [],
      done:
        v.totalMs != null
          ? { status: v.status, totalMs: v.totalMs, timings: v.timings ?? {}, breakdown: (v.timings as { breakdown?: Breakdown } | null)?.breakdown }
          : null,
      cards: (v.relation === "question" ? [] : v.diagramTypes).map((type) => {
        const d = byType.get(type);
        if (!d && stillRunning) return { id: `${v.id}-${type}`, type, phase: v.spec ? ("generating" as const) : ("waiting" as const) };
        if (!d) return { id: `${v.id}-${type}`, type, phase: "failed" as const, lastError: "Not saved: the generation stopped before this diagram finished." };
        return { id: d.id, type, phase: d.status === "failed" ? ("failed" as const) : ("done" as const), result: { ...d, attempts: [] } };
      }),
    },
  };
}
