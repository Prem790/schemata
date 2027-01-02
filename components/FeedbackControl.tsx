"use client";

import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

const TAGS: { id: string; label: string }[] = [
  { id: "wrong-arrows", label: "Wrong arrows" },
  { id: "missing-element", label: "Missing element" },
  { id: "wrong-diagram-type", label: "Wrong UML notation" },
  { id: "messy-layout", label: "Messy layout" },
  { id: "did-not-render", label: "Didn't render" },
  { id: "other", label: "Other" },
];

export type Rating = 1 | -1 | null;
export type Feedback = { rating: Rating; tags: string[]; comment: string };

/** A person's rating of one diagram: good, or what is wrong with it (tags and a comment). Feedback becomes training data. */
export function useDiagramFeedback(diagramId: string | undefined, initial: Feedback) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);

  const send = async (next: Feedback): Promise<boolean> => {
    if (!diagramId || busy) return false;
    setBusy(true);
    try {
      const call = () =>
        next.rating === null
          ? fetch(`/api/feedback?diagram_id=${diagramId}`, { method: "DELETE" })
          : fetch("/api/feedback", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ diagram_id: diagramId, rating: next.rating, tags: next.tags, ...(next.comment.trim() ? { comment: next.comment } : {}) }),
            });
      let res = await call();
      // A diagram that just finished may still be saving; try once more shortly after.
      if (res.status === 404 && next.rating !== null) {
        await new Promise((r) => setTimeout(r, 1200));
        res = await call();
      }
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Couldn't save your rating. Try again.");
      setValue(next);
      toast.success(next.rating === null ? "Rating removed" : "Thanks for telling us");
      return true;
    } catch (err) {
      toast.error((err as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { value, busy, send };
}

/** "What's wrong with this diagram?", shown in the card. */
export function FeedbackForm({ feedback, onClose }: { feedback: ReturnType<typeof useDiagramFeedback>; onClose: () => void }) {
  const { value, busy, send } = feedback;
  const [tags, setTags] = useState(value.tags);
  const [comment, setComment] = useState(value.comment);
  const toggle = (id: string) => setTags((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));
  return (
    <form
      className="mt-3 rounded-xl border p-4"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      onSubmit={async (e) => {
        e.preventDefault();
        if (await send({ rating: -1, tags, comment })) onClose();
      }}
    >
      <fieldset>
        <legend className="text-sm font-semibold">What&apos;s wrong with this diagram?</legend>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {TAGS.map((t, i) => (
            <button
              key={t.id}
              type="button"
              autoFocus={i === 0}
              aria-pressed={tags.includes(t.id)}
              onClick={() => toggle(t.id)}
              className="min-h-9 rounded-full border px-3 text-xs transition-colors hover:bg-accent aria-pressed:border-foreground aria-pressed:bg-accent aria-pressed:font-semibold max-md:min-h-11"
            >
              {t.label}
            </button>
          ))}
        </div>
      </fieldset>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={500}
        rows={2}
        aria-label="What should it look like? Optional"
        placeholder="What should it look like? (optional)"
        className="mt-3 w-full resize-none rounded-md border bg-transparent px-3 py-2 text-base outline-none focus:border-ring sm:text-sm"
      />
      <div className={cn("mt-2 flex flex-wrap items-center justify-end gap-2")}>
        {value.rating === -1 && (
          <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={async () => (await send({ rating: null, tags: [], comment: "" })) && onClose()}>
            Remove rating
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="secondary" disabled={busy} className="min-w-32">
          {busy ? "Sending" : "Send feedback"}
        </Button>
      </div>
    </form>
  );
}
