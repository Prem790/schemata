"use client";

import type { Turn } from "@/lib/useGenerationStream";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "./ui/dropdown-menu";

export type Version = { id: string; no: number; prompt: string };

/** The versions of a design in this chat: every message that drew something. An answer to a question isn't one. */
export function versionsOf(turns: Turn[]): Version[] {
  return turns.flatMap((t, i) => (t.stream.answer || !t.stream.spec ? [] : [{ id: t.id, no: t.versionNo ?? i + 1, prompt: t.prompt }]));
}

/** "Version 2 of 3", and a menu that goes to an earlier one. */
export function VersionMenu({ versions, current, onPick }: { versions: Version[]; current: string | null; onPick: (id: string) => void }) {
  if (versions.length < 2) return null;
  const now = versions.find((v) => v.id === current) ?? versions.at(-1)!;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="font-semibold tabular-nums max-md:h-11">
          Version {now.no}
          <span className="-ml-1 max-sm:hidden">of {versions.at(-1)!.no}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-1.5rem)]" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuRadioGroup value={now.id} onValueChange={onPick}>
          {[...versions].reverse().map((v) => (
            <DropdownMenuRadioItem key={v.id} value={v.id}>
              <span className="min-w-0">
                <span className="block font-medium">Version {v.no}</span>
                <span className="block truncate text-xs text-muted-foreground">{v.prompt}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
