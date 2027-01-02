"use client";
import { track } from "@/lib/analytics/client";

import { ArrowRight, Github } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { parseRepoInput, repoPagePath } from "@/lib/repo/names";
import { cn } from "@/lib/utils";

/** Opens a repository's page. Nothing is analysed until someone presses Generate there. `compact` is the header's quiet version. */
export function RepoInput({ className, compact = false, placeholder = "github.com/owner/repository" }: { className?: string; compact?: boolean; placeholder?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = parseRepoInput(value);
    if (!r) return setError(true);
    if (pathname === "/") track("landing_cta_clicked", { cta: "map_repo" });
    track("repo_submitted", { source: pathname === "/repos" ? "gallery" : pathname === "/" ? "home" : "repo_page" });
    router.push(repoPagePath(r.owner, r.name));
  };
  return (
    <form onSubmit={submit} className={cn("w-full", compact && "relative", className)}>
      <div
        className={cn(
          "flex items-center gap-2 rounded-xl border bg-background pl-3 pr-1.5 focus-within:ring-2 focus-within:ring-ring/50",
          error ? "border-destructive" : "border-input",
          compact ? "h-11" : "h-12",
        )}
      >
        <Github className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(false);
          }}
          placeholder={placeholder}
          aria-label="GitHub repository address"
          aria-invalid={error}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
          autoComplete="off"
          spellCheck={false}
        />
        {compact ? (
          <button type="submit" className="grid size-8 shrink-0 place-items-center rounded-md bg-secondary text-foreground hover:bg-accent" aria-label="Map this repository">
            <ArrowRight className="size-4" aria-hidden />
          </button>
        ) : (
          <button type="submit" className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90">
            Map repo <ArrowRight className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={cn("text-xs text-destructive", compact ? "absolute inset-x-0 top-full z-20 mt-1 rounded-lg border bg-popover px-3 py-2 shadow-lg" : "mt-1.5")}>
          Paste a GitHub address like github.com/owner/repository.
        </p>
      )}
    </form>
  );
}
