"use client";

import { Download, Maximize, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { track } from "@/lib/analytics/client";
import type { RepoLayout } from "@/lib/repo/graph";
import { guideMarkdown } from "@/lib/repo/guide";
import { repoPagePath } from "@/lib/repo/names";
import { type MapFormat, downloadMap, save } from "./downloads";
import { useStage } from "./stage";

const menu = "w-60 rounded-xl p-1.5";
const item = "min-h-10 px-2.5";

export function DownloadMenu({ layout }: { layout: RepoLayout }) {
  const { graph, owner, name } = useStage();
  const get = async (format: MapFormat) => {
    try {
      await downloadMap({ owner, name, graph, layout, format, dark: document.documentElement.classList.contains("dark") });
      track("export_downloaded", { format: `.${format}`, surface: "repo" });
    } catch {
      toast.error("Couldn't make that file. Try another format.");
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" className="h-11">
          <Download className="size-4" aria-hidden /> Download
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={menu}>
        <DropdownMenuItem className={item} onSelect={() => get("png")}>PNG image</DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={() => get("svg")}>SVG image</DropdownMenuItem>
        <DropdownMenuItem className={item} onSelect={() => get("mmd")}>Mermaid (.mmd)</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The page's main action: the link, a README badge, an embed and the Markdown file. */
export function ShareMenu() {
  const { graph, notes, owner, name } = useStage();
  const url = () => window.location.origin + repoPagePath(owner, name);
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
      return true;
    } catch {
      toast.error("Your browser blocked copying. Copy the address from the address bar.");
      return false;
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button className="h-11 px-5 font-bold">
          <Share2 className="size-4" aria-hidden /> Share
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={menu}>
        <DropdownMenuItem className={item} onSelect={() => void copy(url(), "Link copied")}>Copy link</DropdownMenuItem>
        <DropdownMenuItem
          className={item}
          onSelect={async () => {
            const badge = `[![View architecture on Schemata](https://img.shields.io/badge/architecture-Schemata-e9ff45?labelColor=131924)](${url()})`;
            if (await copy(badge, "README badge copied")) track("badge_copied");
          }}
        >
          Copy README badge
        </DropdownMenuItem>
        <DropdownMenuItem
          className={item}
          onSelect={() =>
            void copy(
              `<iframe title="Repository architecture" src="${window.location.origin}/repos/embed/${owner}/${name}" width="100%" height="760" loading="lazy"></iframe>`,
              "Embed code copied",
            )
          }
        >
          Copy embed code
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className={item}
          onSelect={() => {
            save(`${name}.md`, new Blob([guideMarkdown({ owner, name, graph, notes, url: url() })], { type: "text/markdown" }));
            track("markdown_exported");
          }}
        >
          Download as Markdown
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Phones have no room for this beside the zoom buttons. */
export function FullScreenButton() {
  const { setFull } = useStage();
  return (
    <Button variant="secondary" size="icon" className="size-11 sm:hidden" aria-label="Full screen" onClick={() => setFull(true)}>
      <Maximize className="size-4" aria-hidden />
    </Button>
  );
}
