import { FileText, Folder } from "lucide-react";
import type { RepoGraph } from "@/lib/repo/graph";
import { byLayer } from "@/lib/repo/guide";
import { githubUrl } from "@/lib/repo/names";
import { layerForKind, paperVar } from "@/lib/repo/palette";
import { PhoneFold } from "./PhoneFold";
import { Path } from "./panel/parts";
import { PartLink } from "./stage";

/** Every part and connection as text, in the server's HTML: for reading, for search engines and for screen readers. */
export function RepoLists({ graph, owner, name, sha }: { graph: RepoGraph; owner: string; name: string; sha: string }) {
  const groups = byLayer(graph.groups).map((group) => ({ group, parts: graph.parts.filter((p) => p.group === group.id) })).filter((g) => g.parts.length);
  const label = (id: string) => graph.parts.find((p) => p.id === id)?.label ?? id;
  return (
    <>
      <PhoneFold title={`${graph.parts.length} parts`} opens="#part-">
        <div className="repo-paper grid gap-x-6 gap-y-8 sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
          {groups.map(({ group, parts }) => {
            const layer = group.layer ?? layerForKind(group.kind);
            return (
              <div key={group.id} className="min-w-0">
                <h3
                  className="mb-2 inline-block rounded-md border px-2.5 py-1 font-sans text-sm font-semibold"
                  style={{ color: paperVar(layer, "title"), background: paperVar(layer, "area"), borderColor: paperVar(layer, "border") }}
                >
                  {group.label}
                </h3>
                <ul className="text-sm">
                  {parts.map((p) => (
                    <li key={p.id} id={`part-${p.id}`} className="scroll-mt-6 border-t">
                      <details className="group/part">
                        <summary className="part-row py-3 sm:py-2.5">
                          <span className="block font-semibold group-hover/part:underline">{p.label}</span>
                          {p.main && <span className="block truncate font-mono text-xs text-muted-foreground">{p.main.split("/").at(-1)}</span>}
                        </summary>
                        <div className="space-y-2 pb-3">
                          <p className="text-secondary-foreground">{p.description}</p>
                          {p.paths.length > 0 && (
                            <ul className="space-y-1">
                              {p.paths.map((path) => {
                                const folder = path.endsWith("/");
                                return (
                                  <li key={path}>
                                    <a
                                      className="inline-flex items-start gap-1.5 py-[13px] font-mono sm:py-[3px] text-xs text-muted-foreground hover:text-foreground"
                                      href={githubUrl(owner, name, sha, path.replace(/\/$/, ""), folder)}
                                      target="_blank"
                                      rel="noopener noreferrer nofollow"
                                    >
                                      {folder ? <Folder className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <FileText className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                                      <Path path={path} />
                                    </a>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                          <PartLink id={p.id} className="inline-block py-[11px] font-semibold underline sm:py-0.5 decoration-border underline-offset-4 hover:text-link">
                            Show on the map
                          </PartLink>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </PhoneFold>

      {graph.edges.length > 0 && (
        <PhoneFold title={`${graph.edges.length} connections`}>
          <ul className="gap-x-8 text-sm sm:columns-2 lg:columns-3 xl:columns-4">
            {graph.edges.map((e, i) => (
              <li key={i} className="break-inside-avoid py-2.5 sm:py-1.5">
                <PartLink id={e.from} className="font-semibold hover:underline">
                  {label(e.from)}
                </PartLink>{" "}
                <span className="text-muted-foreground">{e.label || "uses"}</span>{" "}
                <PartLink id={e.to} className="font-semibold hover:underline">
                  {label(e.to)}
                </PartLink>
                {e.source === "inferred" && <span className="text-xs text-muted-foreground"> (inferred)</span>}
              </li>
            ))}
          </ul>
        </PhoneFold>
      )}
    </>
  );
}
