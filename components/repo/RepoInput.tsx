"use client";

import { ArrowRight, Github } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { parseRepoInput, repoPagePath } from "@/lib/repo/names";
import { cn } from "@/lib/utils";

/** "Paste a GitHub repository": opens its page on Schemata (nothing is analysed until someone asks for it there). */
export function RepoInput({ className, compact = false }: { className?: string; compact?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parseRepoInput(value);
    if (!r) return setError(true);
    router.push(repoPagePath(r.owner, r.name));
  };
  return (
    <form onSubmit={submit} className={cn("w-full", className)}>
      <div
        className={cn(
          "flex items-center gap-2 rounded-xl border bg-background pl-3 pr-1.5 focus-within:ring-2 focus-within:ring-ring/50",
          error ? "border-destructive" : "border-border",
          compact ? "h-10" : "h-12",
        )}
      >
        <Github className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(false);
          }}
          placeholder="github.com/owner/repository"
          aria-label="GitHub repository address"
          aria-invalid={error}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        <button type="submit" className="send-btn inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90" aria-label="Open repository">
          {compact ? <ArrowRight className="size-4" /> : <>Map it <ArrowRight className="size-4" /></>}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-destructive">
          Paste a GitHub address like github.com/owner/repository.
        </p>
      )}
    </form>
  );
}
