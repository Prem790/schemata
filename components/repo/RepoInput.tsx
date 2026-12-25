"use client";
import { track } from "@/lib/analytics/client";

import { ArrowRight, Github } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { parseRepoInput, repoPagePath } from "@/lib/repo/names";
import { cn } from "@/lib/utils";

// Single-use, in-memory intent. Links, reloads and browser history cannot start paid work.
let request: { path: string; until: number } | null = null;
export function takeGenerate(path: string) {
  const pending = request;
  if (!pending || pending.path !== path.toLowerCase()) return false;
  request = null;
  return pending.until > Date.now();
}

/** The landing page opens a preview. The populated workspace switcher requests generation. */
export function RepoInput({ className, compact = false, initial }: { className?: string; compact?: boolean; initial?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [value, setValue] = useState(initial ?? "");
  const [error, setError] = useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parseRepoInput(value);
    if (!r) return setError(true);
    if (pathname === "/") track("landing_cta_clicked", { cta: "map_repo" });
    track("repo_submitted", { source: pathname === "/repos" ? "gallery" : pathname === "/" ? "home" : "repo_page" });
    const path = repoPagePath(r.owner, r.name);
    if (initial) {
      request = { path: path.toLowerCase(), until: Date.now() + 30_000 };
      if (path.toLowerCase() === window.location.pathname.toLowerCase()) {
        window.dispatchEvent(new Event("repo-generate"));
        request = null;
        return;
      }
    }
    router.push(path);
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
        <button type="submit" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90" aria-label={initial ? "Generate diagram" : "Open repository"}>
          {initial ? "Generate" : compact ? <ArrowRight className="size-4" /> : <>Map repo <ArrowRight className="size-4" /></>}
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
