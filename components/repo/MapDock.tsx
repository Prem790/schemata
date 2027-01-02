"use client";

import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { partLabel, stepEvidence, stepText } from "@/lib/repo/guide";
import { useStage } from "./stage";

const icon = "grid size-11 shrink-0 place-items-center rounded-md hover:bg-accent disabled:opacity-45";

/**
 * Where the panel sits under the map (phones and small tablets), a bar at the bottom of the screen keeps the current
 * step, the open part or the cited parts readable while the map is in view.
 */
export function MapDock() {
  const { graph, flow, step, goToStep, playing, following, play, part, closePart, lit, cite, full, setFull, mapRef, panelRef, showPanel } = useStage();
  const [map, setMap] = useState(false);
  const [panel, setPanel] = useState(false);
  useEffect(() => {
    const seen = (el: Element | null, set: (on: boolean) => void, rootMargin: string) => {
      if (!el) return () => {};
      const observer = new IntersectionObserver(([entry]) => set(entry.isIntersecting), { rootMargin });
      observer.observe(el);
      return () => observer.disconnect();
    };
    // The map counts while a good part of it is on screen, the panel once its top passes the middle.
    const stop = [seen(mapRef.current, setMap, "-160px 0px -120px 0px"), seen(panelRef.current, setPanel, "0px 0px -50% 0px")];
    return () => stop.forEach((s) => s());
  }, [mapRef, panelRef]);
  if (!full && (!map || panel)) return null;

  const details = () => {
    setFull(false);
    requestAnimationFrame(showPanel);
  };
  const open = graph.parts.find((p) => p.id === part);
  if (open)
    return (
      <div className="map-dock" role="region" aria-label="Open part">
        <div className="min-w-0 flex-1 pl-2">
          <p className="truncate font-semibold">{open.label}</p>
          <p className="line-clamp-2 text-xs text-muted-foreground">{open.description}</p>
        </div>
        <Button variant="secondary" className="h-11" onClick={details}>
          Details
        </Button>
        <button type="button" className={icon} aria-label="Close" onClick={closePart}>
          <X className="size-5" />
        </button>
      </div>
    );
  if (lit?.kind === "route" && flow && (following || full))
    return (
      <div className="map-dock" role="region" aria-label="Flow">
        <div className="min-w-0 flex-1 pl-2" aria-live="polite">
          <p className="truncate font-semibold">
            <span className="tabular-nums text-muted-foreground">
              {step + 1} of {flow.steps.length}
            </span>{" "}
            {partLabel(graph, flow.steps[step].part)}
          </p>
          <p className="line-clamp-2 text-xs">{stepText(graph, flow, step)}</p>
          <p className="truncate text-xs text-muted-foreground">{stepEvidence(graph, flow, step)}</p>
        </div>
        <button type="button" className={icon} aria-label="Previous step" disabled={!step} onClick={() => goToStep(step - 1)}>
          <ChevronLeft className="size-5" />
        </button>
        <button type="button" className={icon} aria-label={playing ? "Pause" : "Play"} onClick={() => play(!playing)}>
          {playing ? <Pause className="size-5" /> : <Play className="size-5" />}
        </button>
        <button type="button" className={icon} aria-label="Next step" disabled={step + 1 >= flow.steps.length} onClick={() => goToStep(step + 1)}>
          <ChevronRight className="size-5" />
        </button>
      </div>
    );
  if (lit?.kind === "parts")
    return (
      <div className="map-dock" role="region" aria-label="Parts in the answer">
        <p className="min-w-0 flex-1 pl-2 text-sm">
          <span className="font-semibold">Used in the answer: </span>
          {lit.ids.map((id) => partLabel(graph, id)).join(", ")}
        </p>
        <Button variant="secondary" className="h-11" onClick={details}>
          Answer
        </Button>
        <button type="button" className={icon} aria-label="Clear" onClick={() => cite([])}>
          <X className="size-5" />
        </button>
      </div>
    );
  return null;
}
