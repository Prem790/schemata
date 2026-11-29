"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const TAGS: { id: string; label: string }[] = [
  { id: "wrong-arrows", label: "Wrong arrows" },
  { id: "missing-element", label: "Missing element" },
  { id: "wrong-diagram-type", label: "Wrong UML notation" },
  { id: "messy-layout", label: "Messy layout" },
  { id: "did-not-render", label: "Didn't render" },
  { id: "other", label: "Other" },
];

type Rating = 1 | -1 | null;

/** 👍 / 👎 for one diagram. 👎 asks what was wrong (tags + optional comment); feedback becomes RL training data. */
export function FeedbackControl({
  diagramId,
  initial,
}: {
  diagramId: string;
  initial?: { rating?: Rating; tags?: string[] | null; comment?: string | null };
}) {
  const [rating, setRating] = useState<Rating>(initial?.rating ?? null);
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [comment, setComment] = useState(initial?.comment ?? "");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const flash = (text: string) => {
    setNote(text);
    setTimeout(() => setNote(null), 1800);
  };

  const send = async (next: Rating, nextTags: string[] = [], nextComment = "") => {
    setBusy(true);
    try {
      const call = () =>
        next === null
          ? fetch(`/api/feedback?diagram_id=${diagramId}`, { method: "DELETE" })
          : fetch("/api/feedback", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ diagram_id: diagramId, rating: next, tags: nextTags, ...(nextComment.trim() ? { comment: nextComment } : {}) }),
            });
      let res = await call();
      // A diagram that just finished may still be saving; try once more shortly after.
      if (res.status === 404 && next !== null) {
        await new Promise((r) => setTimeout(r, 1200));
        res = await call();
      }
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Couldn't save feedback.");
      setRating(next);
      setTags(nextTags);
      setComment(nextComment);
      flash(next === null ? "Removed" : "Thanks!");
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleTag = (id: string) => setTags((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  const on = "text-zinc-900 dark:text-zinc-100";

  return (
    <div ref={boxRef} className="relative flex items-center">
      {note && <span className="mr-1 text-[11px] text-zinc-500">{note}</span>}
      <button
        className={`icon-btn ${rating === 1 ? on : ""}`}
        disabled={busy}
        onClick={() => send(rating === 1 ? null : 1)}
        title={rating === 1 ? "Remove rating" : "Good diagram"}
        aria-label="Good diagram"
        aria-pressed={rating === 1}
      >
        <ThumbsUp size={15} fill={rating === 1 ? "currentColor" : "none"} />
      </button>
      <button
        className={`icon-btn ${rating === -1 ? on : ""}`}
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
        title="Something's wrong"
        aria-label="Something's wrong"
        aria-pressed={rating === -1}
        aria-expanded={open}
      >
        <ThumbsDown size={15} fill={rating === -1 ? "currentColor" : "none"} />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-20 mt-1 w-72 rounded-xl border border-zinc-200 bg-white p-3 text-left shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
          <p className="text-xs font-medium">What's wrong with this diagram?</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {TAGS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTag(t.id)}
                className={`rounded-full border px-2 py-0.5 text-[11px] ${
                  tags.includes(t.id)
                    ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                    : "border-zinc-300 text-zinc-600 hover:border-zinc-400 dark:border-zinc-700 dark:text-zinc-300"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Optional: what should it look like?"
            className="mt-2 w-full resize-none rounded-lg border border-zinc-200 bg-transparent px-2 py-1.5 text-xs outline-none focus:border-zinc-400 dark:border-zinc-700"
          />
          <div className="mt-2 flex items-center justify-between">
            {rating === -1 ? (
              <button type="button" className="text-[11px] text-zinc-500 hover:underline" onClick={() => (setOpen(false), send(null))}>
                Remove rating
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => (setOpen(false), send(-1, tags, comment))}
              className="rounded-md bg-zinc-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Send feedback
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
