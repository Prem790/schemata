/**
 * A prompt typed on the landing page by someone who isn't signed in yet. It is kept in sessionStorage (this tab only,
 * gone when the tab closes), survives the sign-in redirects, and runs once the app opens.
 */
import { normalizeDiagramTypes, type DiagramType } from "@/lib/uml/types";

const KEY = "schemata:pending-prompt";
const MAX_PROMPT = 8000;

export type PendingPrompt = { prompt: string; types: DiagramType[] };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function store(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function savePendingPrompt(value: PendingPrompt, s: Store | null = store()): void {
  try {
    s?.setItem(KEY, JSON.stringify({ prompt: value.prompt.slice(0, MAX_PROMPT), types: value.types }));
  } catch {
    // Storage full or blocked: the visitor just types it again after signing in.
  }
}

/** Reads and removes the pending prompt, so it runs at most once. Anything malformed is dropped. */
export function takePendingPrompt(s: Store | null = store()): PendingPrompt | null {
  if (!s) return null;
  let raw: string | null = null;
  try {
    raw = s.getItem(KEY);
    s.removeItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as { prompt?: unknown; types?: unknown };
    if (typeof data.prompt !== "string" || !data.prompt.trim() || !Array.isArray(data.types)) return null;
    const types = normalizeDiagramTypes(data.types.filter((t): t is string => typeof t === "string"));
    if (!types.ok || types.types.length === 0) return null;
    return { prompt: data.prompt.slice(0, MAX_PROMPT), types: types.types };
  } catch {
    return null;
  }
}
