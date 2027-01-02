"use client";

import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { githubUrl } from "@/lib/repo/names";
import { proseTokens, moduleWords } from "@/lib/repo/display";
import { cn } from "@/lib/utils";
import { useStage } from "../stage";

/** Small pieces the panel's tabs share. */

export const sectionTitle = "mt-6 mb-2 font-display text-lg font-semibold tracking-tight";

/** A long path wraps after a slash, not in the middle of a name. */
export function Path({ path }: { path: string }) {
  return (
    <span className="min-w-0 [overflow-wrap:anywhere]">
      {path.split(/(?<=\/)/).map((piece, i) => (
        <Fragment key={i}>
          {i > 0 && <wbr />}
          {piece}
        </Fragment>
      ))}
    </span>
  );
}

/** A file or folder on GitHub, at the commit the map was made from. */
export function FileLink({ path, line, className, children }: { path: string; line?: number; className?: string; children?: React.ReactNode }) {
  const { owner, name, sha } = useStage();
  const folder = path.endsWith("/");
  return (
    <a
      className={cn("inline-block py-[13px] font-mono text-xs underline decoration-border underline-offset-4 hover:text-link hover:decoration-current sm:py-[3px]", className)}
      target="_blank"
      rel="noopener noreferrer nofollow"
      href={githubUrl(owner, name, sha, path.replace(/\/$/, ""), folder) + (line ? `#L${line}` : "")}
    >
      {children ?? <Path path={path} />}
    </a>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState("");
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setStatus("Copied");
        } catch {
          setStatus("Couldn't copy");
        }
        setTimeout(() => setStatus(""), 2000);
      }}
    >
      <span aria-live="polite">{status || label}</span>
    </Button>
  );
}

/** Text in which a part named by its id becomes a button that shows it on the map. */
export function Prose({ text }: { text: string }) {
  const { graph, openPart } = useStage();
  return proseTokens(text).map((token, i) => {
    const part = token.length > 2 ? graph.parts.find((p) => p.id === token) : undefined;
    if (part)
      return (
        <button key={i} type="button" className="font-semibold underline decoration-border underline-offset-4 hover:text-link" onClick={() => openPart(part.id, true)}>
          {part.label}
        </button>
      );
    if (/^`[^`]+`$/.test(token))
      return (
        <code key={i} className="font-mono text-xs [overflow-wrap:anywhere]">
          {token.slice(1, -1)}
        </code>
      );
    return moduleWords(token);
  });
}

/** The shape of five steps, while a tab's code is on its way. It stays hidden for 200 ms, so a quick load doesn't flash. */
export function PanelSkeleton() {
  return (
    <div aria-hidden className="skeleton-late space-y-5 pt-3">
      {[72, 56, 64, 48, 60].map((w) => (
        <div key={w} className="space-y-2">
          <div className="h-4 rounded-sm bg-skeleton" style={{ width: `${w - 24}%` }} />
          <div className="h-3.5 rounded-sm bg-skeleton" style={{ width: `${w + 20}%` }} />
        </div>
      ))}
    </div>
  );
}
