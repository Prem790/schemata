"use client";

import { type RefObject, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { track } from "@/lib/analytics/client";
import type { RepoAnalysis } from "@/lib/db/repos";
import type { Flow } from "@/lib/repo/guide";
import { cn } from "@/lib/utils";
import { useBackToClose } from "../useBackToClose";

/**
 * What the map and the panel beside it share on a repository page: the open tab, the open part, the flow being read or
 * played, and what the map should light up and look at.
 */
export type Tab = "overview" | "flows" | "files" | "ask";
export type RepoData = Pick<RepoAnalysis, "graph" | "facts" | "sha"> & { owner: string; name: string; notes: RepoAnalysis["insights"] };
export type Lit = { kind: "route"; steps: string[]; current: number; playing: boolean } | { kind: "parts"; ids: string[] } | null;

/** One step of a playing flow. */
const STEP_MS = 2000;

type Stage = RepoData & {
  embedded: boolean;
  tab: Tab;
  openTab: (tab: Tab) => void;
  part: string | null;
  /** Shows a part's details. `look` also moves the map to it, for when it was chosen somewhere else. */
  openPart: (id: string, look?: boolean) => void;
  closePart: () => void;
  focused: boolean;
  setFocused: (on: boolean) => void;
  flow: Flow | undefined;
  flowIndex: number;
  step: number;
  playing: boolean;
  /** The flow has been played or stepped through since its tab was opened. */
  following: boolean;
  chooseFlow: (index: number) => void;
  goToStep: (step: number) => void;
  play: (on: boolean) => void;
  /** The parts the last answer cites. */
  cited: string[];
  cite: (ids: string[], look?: boolean) => void;
  draft: { text: string } | null;
  askAbout: (label: string) => void;
  lit: Lit;
  /** The parts the map should show. None means the whole map. */
  camera: { ids: string[] } | null;
  look: (ids: string[]) => void;
  full: boolean;
  setFull: (on: boolean) => void;
  mapRef: RefObject<HTMLDivElement | null>;
  panelRef: RefObject<HTMLElement | null>;
  showMap: () => void;
  showPanel: () => void;
};

const Context = createContext<Stage | null>(null);
export function useStage(): Stage {
  const stage = useContext(Context);
  if (!stage) throw new Error("useStage needs a RepoStage above it");
  return stage;
}

/** Scrolling glides, except for people who asked for less motion. */
export const glide = (): ScrollBehavior => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

/** The map and the panel sit side by side from this width (see repo.css). */
const sideBySide = () => window.matchMedia("(min-width: 1024px)").matches;

export function RepoStage({ data, embedded = false, children }: { data: RepoData; embedded?: boolean; children: React.ReactNode }) {
  const { graph, notes } = data;
  const [tab, setTab] = useState<Tab>("overview");
  const [part, setPart] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [flowIndex, setFlowIndex] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [following, setFollowing] = useState(false);
  const [cited, setCited] = useState<string[]>([]);
  const [draft, setDraft] = useState<{ text: string } | null>(null);
  const [camera, setCamera] = useState<{ ids: string[] } | null>(null);
  const [full, setFull] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const flow = notes?.flows[flowIndex];

  const look = useCallback((ids: string[]) => setCamera({ ids }), []);
  const lookAtAll = useCallback(() => setCamera({ ids: [] }), []);
  const showMap = useCallback(() => mapRef.current?.scrollIntoView({ block: sideBySide() ? "nearest" : "start", behavior: glide() }), []);
  const showPanel = useCallback(() => panelRef.current?.scrollIntoView({ block: sideBySide() ? "nearest" : "start", behavior: glide() }), []);

  const openTab = useCallback((next: Tab) => {
    setTab(next);
    setPart(null);
    setFocused(false);
    setPlaying(false);
    setFollowing(false);
    lookAtAll();
  }, [lookAtAll]);
  const openPart = useCallback(
    (id: string, move = false) => {
      if (!graph.parts.some((p) => p.id === id)) return;
      setPlaying(false);
      setPart(id);
      if (move) look([id]);
    },
    [graph, look],
  );
  const closePart = useCallback(() => {
    setPart(null);
    setFocused(false);
  }, []);

  // The view covers the arrow into the step: the part before and the part itself.
  const viewStep = useCallback(
    (f: Flow | undefined, i: number) => {
      if (f) look([...(i ? [f.steps[i - 1].part] : []), f.steps[i].part]);
    },
    [look],
  );
  const chooseFlow = useCallback((index: number) => {
    setFlowIndex(index);
    setStep(0);
    setPlaying(false);
    setPart(null);
    setFollowing(false);
    setTab("flows");
    lookAtAll();
  }, [lookAtAll]);
  const goToStep = useCallback(
    (i: number) => {
      setPart(null);
      setStep(i);
      setFollowing(true);
      viewStep(flow, i);
      if (!sideBySide()) showMap();
    },
    [flow, viewStep, showMap],
  );
  const play = useCallback(
    (on: boolean) => {
      setPlaying(on);
      if (!on) return lookAtAll();
      if (!flow) return;
      track("flow_played", { steps: flow.steps.length });
      const from = step === flow.steps.length - 1 ? 0 : step;
      setPart(null);
      setStep(from);
      setFollowing(true);
      viewStep(flow, from);
      if (!sideBySide()) showMap();
    },
    [flow, step, viewStep, showMap, lookAtAll],
  );
  useEffect(() => {
    if (!playing || !flow) return;
    const timer = setTimeout(() => {
      if (step + 1 >= flow.steps.length) {
        setPlaying(false);
        lookAtAll();
        return;
      }
      setStep(step + 1);
      viewStep(flow, step + 1);
    }, STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, flow, step, viewStep, lookAtAll]);

  const cite = useCallback(
    (ids: string[], move = true) => {
      setCited(ids);
      if (move && ids.length) look(ids);
    },
    [look],
  );
  const askAbout = useCallback(
    (label: string) => {
      openTab("ask");
      setDraft({ text: `How does ${label} work?` });
      showPanel();
    },
    [openTab, showPanel],
  );

  // Links people already have: #ask, #ask=<part> and #part-<part>.
  useEffect(() => {
    if (embedded) return;
    const read = () => {
      const hash = location.hash;
      if (hash === "#ask") {
        openTab("ask");
        showPanel();
        return;
      }
      const asked = graph.parts.find((p) => hash === `#ask=${encodeURIComponent(p.id)}`);
      if (asked) return askAbout(asked.label);
      const linked = graph.parts.find((p) => hash === `#part-${p.id}`);
      if (linked) {
        openPart(linked.id, true);
        showMap();
      }
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [embedded, graph, openTab, openPart, askAbout, showPanel, showMap]);

  const lit = useMemo<Lit>(() => {
    if (tab === "flows" && flow) return { kind: "route", steps: flow.steps.map((s) => s.part), current: step, playing };
    if (tab === "ask" && cited.length) return { kind: "parts", ids: cited };
    return null;
  }, [tab, flow, step, playing, cited]);

  const value: Stage = {
    ...data, embedded, tab, openTab, part, openPart, closePart, focused, setFocused, flow, flowIndex, step, playing, following, chooseFlow, goToStep, play,
    cited, cite, draft, askAbout, lit, camera, look, full, setFull, mapRef, panelRef, showMap, showPanel,
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** The map with its panel. In full screen it covers the window, and the browser's own full screen is used where it exists. */
export function StageFrame({ children }: { children: React.ReactNode }) {
  const { full, setFull } = useStage();
  const box = useRef<HTMLDivElement>(null);
  useBackToClose(full, () => setFull(false));
  useEffect(() => {
    if (!full) return;
    void box.current?.requestFullscreen?.().catch(() => {});
    const left = () => !document.fullscreenElement && setFull(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setFull(false);
    document.addEventListener("fullscreenchange", left);
    document.addEventListener("keydown", key);
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("fullscreenchange", left);
      document.removeEventListener("keydown", key);
      document.documentElement.style.overflow = overflow;
      if (document.fullscreenElement) void document.exitFullscreen();
    };
  }, [full, setFull]);
  return (
    <div ref={box} className={cn("stage", full && "stage-full")}>
      {children}
    </div>
  );
}

/** A part's name anywhere on the page. It opens the part beside the map, and works as a plain link without JavaScript. */
export function PartLink({ id, className, children }: { id: string; className?: string; children: React.ReactNode }) {
  const { openPart, showMap } = useStage();
  return (
    <a
      href={`#part-${id}`}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        openPart(id, true);
        showMap();
      }}
    >
      {children}
    </a>
  );
}
