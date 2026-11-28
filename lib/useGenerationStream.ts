"use client";

import { useCallback, useRef, useState } from "react";
import type { DiagramResult } from "@/lib/generation/orchestrator";
import type { DesignSpec } from "@/lib/schemas";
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
  spec: DesignSpec | null;
  specMs: number | null;
  specIssues: string[];
  specFixed: boolean;
  specAutoAdded: string[];
  model: string | null;
  cards: CardState[];
  done: { status: string; totalMs: number; timings: Record<string, number> } | null;
};

/** One prompt and everything generated for it. */
export type Turn = {
  id: string;
  prompt: string;
  types: DiagramType[];
  startedAt: number;
  stream: StreamState;
};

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
});

/** Applies one SSE event from /api/generate to a turn's stream state. */
function reduce(s: StreamState, event: string, data: any): StreamState {
  const card = (id: string, patch: Partial<CardState>) => ({
    ...s,
    cards: s.cards.map((c) => (c.id === id ? { ...c, ...patch } : c)),
  });
  switch (event) {
    case "started":
      return { ...s, model: data.model, cards: data.diagrams.map((d: { id: string; type: DiagramType }) => ({ ...d, phase: "waiting" })) };
    case "spec":
      return {
        ...s,
        spec: data.spec,
        specMs: data.ms,
        specIssues: data.issues ?? [],
        specFixed: !!data.fixed,
        specAutoAdded: data.autoAdded ?? [],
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

/** A chat: a list of turns, each streamed from POST /api/generate. */
export function useChat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const update = (id: string, fn: (s: StreamState) => StreamState) =>
    setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, stream: fn(t.stream) } : t)));

  const send = useCallback(async (prompt: string, types: DiagramType[]) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const id = crypto.randomUUID();
    setTurns((ts) => [...ts, { id, prompt, types, startedAt: Date.now(), stream: emptyStream() }]);

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, diagram_types: types }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => null);
        update(id, (s) => ({ ...finish(s, "Request failed."), error: err?.error?.message ?? `Request failed (${res.status})` }));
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
          if (event && data) update(id, (s) => reduce(s, event, JSON.parse(data)));
        }
      }
      update(id, (s) => (s.running ? finish(s, "The connection closed before this diagram finished.") : s));
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        update(id, (s) => finish(s, "Stopped."));
        return;
      }
      update(id, (s) => ({ ...finish(s, "Request failed."), error: (err as Error).message }));
    }
  }, []);

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setTurns([]);
  }, []);

  const running = turns.some((t) => t.stream.running);
  return { turns, running, send, stop, reset };
}
