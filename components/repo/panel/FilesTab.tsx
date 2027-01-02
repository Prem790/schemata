"use client";

import { ChevronDown, ChevronRight, FileText, Folder } from "lucide-react";
import { useMemo, useState } from "react";
import { depthOf, fileRows, fileTreeText } from "@/lib/repo/guide";
import { useStage } from "../stage";
import { CopyButton, FileLink, Path } from "./parts";

const lastName = (path: string) => path.replace(/\/$/, "").split("/").at(-1)!;

/** The files and folders the analysis describes, as a tree. */
export function FilesTab() {
  const { graph, notes } = useStage();
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<string[]>([]);
  const all = useMemo(() => fileRows(graph, notes), [graph, notes]);
  const q = query.trim().toLowerCase();
  const rows = q
    ? all.filter((r) => `${r.path} ${r.description}`.toLowerCase().includes(q))
    : all.filter((r) => !closed.some((folder) => r.path !== folder && r.path.startsWith(folder)));
  return (
    <div className="text-sm">
      <div className="mb-3 flex items-center gap-2">
        <input
          type="search"
          aria-label="Filter files and folders"
          placeholder="Filter files"
          className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-3 text-base placeholder:text-muted-foreground sm:text-sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <CopyButton text={fileTreeText(q ? rows : all)} label="Copy tree" />
      </div>
      {!rows.length && <p className="py-2 text-muted-foreground">No file or folder matches.</p>}
      <ul>
        {rows.map(({ path, description }) => {
          const folder = path.endsWith("/");
          const open = !closed.includes(path);
          return (
            <li key={path} className="border-t first:border-t-0 max-sm:pb-1 sm:py-2" style={{ paddingLeft: q ? 0 : Math.min(5, depthOf(path)) * 12 }}>
              <div className="flex items-start gap-1.5">
                {folder && !q ? (
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${lastName(path)} folder`}
                    className="grid size-11 shrink-0 place-items-center rounded-sm hover:bg-accent sm:-my-0.5 sm:size-6"
                    onClick={() => setClosed(open ? [...closed, path] : closed.filter((x) => x !== path))}
                  >
                    {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                  </button>
                ) : (
                  <span className="grid h-11 w-11 shrink-0 place-items-center text-muted-foreground sm:h-6 sm:w-6">{folder ? <Folder className="size-4" /> : <FileText className="size-4" />}</span>
                )}
                <div className="min-w-0">
                  <FileLink path={path} className="no-underline hover:underline">
                    {q ? <Path path={path} /> : <span className="[overflow-wrap:anywhere]">{lastName(path) + (folder ? "/" : "")}</span>}
                  </FileLink>
                  {description && <p className="text-muted-foreground max-sm:-mt-2 max-sm:pb-2">{description}</p>}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
