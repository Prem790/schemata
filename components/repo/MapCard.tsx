import { Star } from "lucide-react";
import { FunnelLink } from "@/components/FunnelLink";
import type { GalleryItem } from "@/lib/db/repos";
import { repoPagePath } from "@/lib/repo/names";
import { countText } from "@/lib/words";

/** One repository in the gallery: the top of its real map, then what it is. `first`: in the first row, so load it at once. */
export function MapCard({ repo: r, first }: { repo: GalleryItem; first: boolean }) {
  const picture = (theme: "light" | "dark") => `/api/repos/picture?${new URLSearchParams({ owner: r.owner, name: r.name, sha: r.sha, theme })}`;
  return (
    <FunnelLink intent="gallery" href={repoPagePath(r.owner, r.name)} className="map-card">
      {r.drawn && (
        <span className="map-card-picture" aria-hidden>
          {(["light", "dark"] as const).map((t) => (
            // A stored SVG at its own size, which next/image doesn't resize. A lazy picture of the
            // hidden theme is never fetched; the first row fetches both, as only the browser knows the theme.
            // eslint-disable-next-line @next/next/no-img-element
            <img key={t} src={picture(t)} alt="" loading={first ? "eager" : "lazy"} decoding="async" fetchPriority={first ? "high" : undefined} className={t === "light" ? "dark:hidden" : "hidden dark:block"} />
          ))}
        </span>
      )}
      <span className="block px-5 py-4">
        <span className="flex items-baseline justify-between gap-3">
          <strong className="min-w-0 truncate font-display text-lg font-semibold">
            <span className="font-normal text-muted-foreground">{r.owner}/</span>
            {r.name}
          </strong>
          <span className="inline-flex shrink-0 items-center gap-3 text-sm text-muted-foreground">
            {r.language}
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Star className="size-3.5" aria-hidden /> <span className="sr-only">Stars: </span>
              {countText(r.stars)}
            </span>
          </span>
        </span>
        <span className="mt-1 line-clamp-2 text-sm text-secondary-foreground">{r.summary}</span>
      </span>
    </FunnelLink>
  );
}
