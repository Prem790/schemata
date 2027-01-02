"use client";

import { track } from "@/lib/analytics/client";
import { Button } from "./ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";

export type DownloadItem = { label: string; description?: string; hint: string; href?: string; onSelect?: () => void };

/** A button with a menu of files to download. `tracked`: count the download (the app does; shared links don't). */
export function DownloadMenu({
  items,
  label,
  className,
  variant = "secondary",
  align = "start",
  tracked = false,
}: {
  items: DownloadItem[];
  label: string;
  className?: string;
  variant?: "default" | "secondary";
  align?: "start" | "end";
  tracked?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={variant} className={className}>
          {label}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-72">
        {items.map((it) => {
          const text = (
            <>
              <span className="min-w-0 flex-1">
                {it.label}
                {it.description && <span className="block text-xs text-muted-foreground">{it.description}</span>}
              </span>
              <span className="text-xs text-muted-foreground">{it.hint}</span>
            </>
          );
          const onSelect = () => {
            it.onSelect?.();
            if (!tracked) return;
            track("export_downloaded", { format: it.hint, surface: "design" });
            if (it.hint === ".md") track("markdown_exported");
          };
          return (
            <DropdownMenuItem key={it.label} asChild={!!it.href} onSelect={onSelect}>
              {/* `download`: if the file can't be made, the browser says so instead of leaving the page for an error message. */}
              {it.href ? (
                <a href={it.href} download>
                  {text}
                </a>
              ) : (
                text
              )}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
