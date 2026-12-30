"use client";
import { visitorHeaders } from "@/lib/analytics/client";
import { useEffect, useState, useRef } from "react";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { mapTags } from "@/lib/feedback/tags";
import { Button } from "@/components/ui/button";
type Target = { analysisId: string } | { eventId: string };
type Vote = { rating: 1 | -1; tags: string[]; comment: string };
export function RepoFeedback(target: Target) {
  const map = "analysisId" in target;
  const query = new URLSearchParams(target).toString();
  const [vote, setVote] = useState<Vote>();
  const [edit, expand] = useState(false);
  const [pending, wait] = useState(false);
  const [error, report] = useState("");
  const [saved, confirm] = useState(false);
  const [loading, load] = useState(true);
  // Long Ask histories can contain twenty answers. Load only ratings near the viewport.
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    const read = () =>
      fetch("/api/feedback/repo?" + query, {
        signal: ctrl.signal,
        cache: "no-store",
      })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const v = await r.json();
          if (v) setVote({ ...v, comment: v.comment ?? "" });
        })
        .catch(() => {
          if (!ctrl.signal.aborted) report("Could not load your rating.");
        })
        .finally(() => {
          if (!ctrl.signal.aborted) load(false);
        });
    if (map || !host.current || !("IntersectionObserver" in window)) {
      void read();
      return () => ctrl.abort();
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          observer.disconnect();
          void read();
        }
      },
      { rootMargin: "160px" },
    );
    observer.observe(host.current);
    return () => {
      observer.disconnect();
      ctrl.abort();
    };
  }, [query, map]);
  async function save(v: Vote) {
    if (pending) return;
    wait(true);
    report("");
    confirm(false);
    try {
      const r = await fetch("/api/feedback/repo", {
        method: "POST",
        headers: { ...visitorHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify(
          map ? { ...target, ...v } : { ...target, rating: v.rating },
        ),
      });
      if (!r.ok) return report((await r.json()).error);
      setVote(v);
      confirm(true);
      expand(false);
    } catch {
      report("Could not save your rating. Try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <div ref={host} className="my-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">
          {map ? "Was this map accurate?" : "Was this answer helpful?"}
        </span>
        {([1, -1] as const).map((r) => {
          const Icon = r === 1 ? ThumbsUp : ThumbsDown;
          return (
            <button
              key={r}
              type="button"
              disabled={loading || pending}
              aria-pressed={vote?.rating === r}
              aria-label={
                map
                  ? r === 1
                    ? "Accurate map"
                    : "Inaccurate map"
                  : r === 1
                    ? "Helpful answer"
                    : "Unhelpful answer"
              }
              onClick={() =>
                void save({ tags: [], comment: "", ...vote, rating: r })
              }
              className="grid size-11 place-items-center sm:size-9 rounded-full border hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary disabled:opacity-60"
            >
              <Icon size={16} />
            </button>
          );
        })}
        {map && vote && (
          <button
            type="button"
            className="min-h-11 underline underline-offset-4 sm:min-h-9"
            aria-expanded={edit}
            onClick={() => expand(!edit)}
          >
            {edit ? "Hide details" : "Add or edit details"}
          </button>
        )}
        <span role="status" className="text-xs text-muted-foreground">
          {pending ? "Saving…" : saved ? "Saved" : ""}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {map && vote && edit && (
        <form
          className="mt-3 max-w-xl space-y-3 rounded-xl border p-4"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void save({
              rating: vote.rating,
              tags: data.getAll("tags").map(String),
              comment: String(data.get("comment") ?? ""),
            });
          }}
        >
          <fieldset className="flex flex-wrap gap-2">
            <legend className="mb-2">What could we improve? (optional)</legend>
            {mapTags.map((tag) => (
              <label
                key={tag}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 sm:min-h-9"
              >
                <input
                  name="tags"
                  type="checkbox"
                  value={tag}
                  defaultChecked={vote.tags.includes(tag)}
                />
                {tag}
              </label>
            ))}
          </fieldset>
          <textarea
            aria-label="Map comment"
            className="block w-full rounded-lg border bg-transparent p-3"
            name="comment"
            defaultValue={vote.comment}
            maxLength={2000}
            placeholder="Additional context (optional)"
          />
          <Button size="sm" variant="secondary" type="submit" disabled={pending}>
            Save details
          </Button>
        </form>
      )}
    </div>
  );
}
