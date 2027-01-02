/**
 * The page while a repository is being read: the same map frame and panel, with plain shapes where the map and its steps
 * will be. One neutral colour and no arrows or labels, so nobody takes them for a real map.
 */
const BANDS = [
  { boxes: 3, inset: "10%" },
  { boxes: 4, inset: "18%" },
  { boxes: 4, inset: "8%" },
  { boxes: 3, inset: "22%" },
];

export function MapSkeleton({ status, note }: { status: string; note: string }) {
  return (
    <div className="stage">
      <div className="map-frame">
        <div className="map-canvas flex flex-col">
          <div className="p-5 sm:p-6" role="status" aria-live="polite">
            <p className="font-display text-lg font-semibold tracking-tight">{status}</p>
            <p className="text-sm text-muted-foreground">{note}</p>
          </div>
          <div aria-hidden className="skeleton-late flex min-h-0 flex-1 flex-col justify-evenly gap-4 px-6 pb-8">
            {BANDS.map((b, i) => (
              <div key={i} className="flex flex-1 items-center justify-evenly gap-3 rounded-xl border bg-muted/50 px-4" style={{ marginInline: `0 ${b.inset}` }}>
                {Array.from({ length: b.boxes }, (_, j) => (
                  <div key={j} className="h-9 w-24 min-w-0 shrink rounded-md bg-skeleton" />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <section aria-hidden className="repo-panel">
        <div className="flex shrink-0 gap-1 rounded-xl bg-muted p-1 text-center text-sm font-semibold text-muted-foreground">
          {["Overview", "Flows", "Files", "Ask"].map((t) => (
            <span key={t} className="flex min-h-11 flex-1 items-center justify-center">
              {t}
            </span>
          ))}
        </div>
        <div className="skeleton-late space-y-6 px-2 pt-5">
          {[56, 40, 48, 36, 44].map((w) => (
            <div key={w} className="flex gap-4">
              <div className="size-5 rounded-sm bg-skeleton" />
              <div className="flex-1 space-y-2">
                <div className="h-4 rounded-sm bg-skeleton" style={{ width: `${w}%` }} />
                <div className="h-3.5 rounded-sm bg-skeleton" style={{ width: `${w + 40}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
