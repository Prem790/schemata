import { AlertTriangle, Check, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { CardState } from "@/lib/useGenerationStream";

export const fmtSeconds = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

export function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Small status icon for a diagram: waiting, working, valid, valid-with-notes, failed. */
export function PhaseIcon({ card }: { card: CardState }) {
  if (card.phase === "done") {
    const r = card.result;
    if (r?.mode === "reused") return <Check size={13} className="text-muted-foreground" />;
    const notes = r?.status === "repaired" || !!r?.issues.length || !!r?.missing.length;
    return <Check size={13} className={notes ? "text-warning" : "text-success"} />;
  }
  if (card.phase === "failed") return <AlertTriangle size={13} className="text-destructive" />;
  if (card.phase === "waiting") return <span className="inline-block h-1.5 w-1.5 rounded-full bg-muted-foreground" />;
  return <Loader2 size={13} className="animate-spin text-muted-foreground" />;
}

// ---- Progress wording: neutral about the outcome (we don't know yet if it's an update or a new design), lightly playful.

export const DESIGN_PHRASES = [
  "Putting on the architect hat…",
  "Drawing boxes and arrows…",
  "Untangling the dependencies…",
  "Sketching the architecture…",
  "Deciding who talks to whom…",
  "Checking every requirement has a home…",
  "Pinning down the requirements…",
  "Reviewing it like a principal architect…",
  "Walking every failure path…",
];
export const FOLLOW_UP_OPENER = "Looking back through this chat…";
export const DRAWING_PHRASES = ["Sharpening the pencils…", "Lining up the boxes…", "Connecting the dots…"];

function shuffled<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Cycles through the phrases in a random order (optionally starting with `first`) while `active`. */
export function useRotatingPhrase(phrases: string[], active: boolean, first?: string, everyMs = 3000): string {
  const order = useMemo(() => (first ? [first, ...shuffled(phrases)] : shuffled(phrases)), [phrases, first]);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setI((n) => n + 1), everyMs);
    return () => clearInterval(t);
  }, [active, everyMs]);
  return order[i % order.length];
}

/** A stable random pick per id, so a card keeps its phrase instead of flickering on every render. */
export function pickFor(id: string, phrases: string[]): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return phrases[h % phrases.length];
}
