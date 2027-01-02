"use client";

import { useEffect, useState } from "react";
import { CardSkeleton } from "./DiagramCard";

/** Whole seconds since `from`. */
function useSeconds(from: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.floor((now - from) / 1000));
}

/** The one line that says what is happening now, such as "Drawing the sequence diagram". Only the words are announced. */
export function StatusLine({ text, startedAt }: { text: string; startedAt: number }) {
  const seconds = useSeconds(startedAt);
  return (
    <p className="flex items-center gap-2.5">
      <span className="size-2 shrink-0 animate-pulse rounded-full bg-signal ring-1 ring-signal-ink/40" aria-hidden />
      <span role="status" className="font-semibold">
        {text}
      </span>
      <span className="text-sm tabular-nums text-muted-foreground" aria-hidden>
        {seconds} s
      </span>
    </p>
  );
}

/** Two lines of text, where the reply's own words will be. */
export function TextSkeleton() {
  return (
    <div className="skeleton-late space-y-2.5" aria-hidden>
      <div className="h-4 w-11/12 max-w-[70ch] rounded-sm bg-skeleton" />
      <div className="h-4 w-3/5 max-w-[45ch] rounded-sm bg-skeleton" />
    </div>
  );
}

/** A saved chat on its way: one message, two lines and one card frame. */
export function ChatSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1120px] space-y-5 px-4 py-6">
      <p role="status" className="sr-only">
        Opening your design
      </p>
      <div className="skeleton-late flex justify-end" aria-hidden>
        <div className="h-14 w-3/5 max-w-[420px] rounded-2xl rounded-br-sm bg-skeleton" />
      </div>
      <TextSkeleton />
      <CardSkeleton />
    </div>
  );
}
