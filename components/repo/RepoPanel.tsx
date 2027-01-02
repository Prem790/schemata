"use client";

import { ArrowLeft } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { track } from "@/lib/analytics/client";
import { FlowsTab } from "./panel/FlowsTab";
import { OverviewTab } from "./panel/OverviewTab";
import { PanelSkeleton } from "./panel/parts";
import { type Tab, useStage } from "./stage";

const loading = () => <PanelSkeleton />;
const FilesTab = dynamic(() => import("./panel/FilesTab").then((m) => m.FilesTab), { ssr: false, loading });
const AskTab = dynamic(() => import("./panel/AskTab").then((m) => m.AskTab), { ssr: false, loading });
const PartDetails = dynamic(() => import("./PartInspector").then((m) => m.PartDetails), { ssr: false, loading });

export type AskSettings = {
  signed: boolean;
  /** Questions a day. */
  allowance: number;
  siteKey: string | null;
  /** TensorPass site key. Without one the visitor cannot use their own AI here. */
  ownAiKey: string | null;
};

const TABS: { id: Tab; label: string; event: string }[] = [
  { id: "overview", label: "Overview", event: "overview" },
  { id: "flows", label: "Flows", event: "flows" },
  // "structure" is this tab's name in the analytics since before it was called Files.
  { id: "files", label: "Files", event: "structure" },
  { id: "ask", label: "Ask", event: "ask" },
];

/** Everything that explains the map, beside it: four tabs, or the details of the part that is open. */
export function RepoPanel({ analysisId, ask }: { analysisId: string; ask: AskSettings }) {
  const { tab, openTab, part, closePart, notes, panelRef, full } = useStage();
  const tabs = TABS.filter((t) => t.id !== "flows" || notes?.flows.length);
  // A tab is built when it is first opened, then kept, so a half-written question survives a look at another tab.
  const [opened, setOpened] = useState<Tab[]>(["overview"]);
  if (!opened.includes(tab)) setOpened([...opened, tab]);
  const viewed = useRef<Tab | null>(null);
  useEffect(() => {
    if (viewed.current === tab) return;
    viewed.current = tab;
    track("guide_tab_viewed", { tab: TABS.find((t) => t.id === tab)!.event });
    if (tab === "ask" && !ask.signed) track("signup_prompt_shown", { trigger: "ask_history" });
  }, [tab, ask.signed]);

  const details = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (part) details.current?.focus({ preventScroll: true });
  }, [part]);

  const move = (e: React.KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = tabs[(tabs.findIndex((t) => t.id === tab) + step + tabs.length) % tabs.length];
    openTab(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  };
  const body = (id: Tab, content: React.ReactNode) =>
    opened.includes(id) && (
      <div key={id} role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} hidden={tab !== id || !!part} className="panel-body">
        {content}
      </div>
    );

  return (
    <section ref={panelRef} aria-label="About this repository" className="repo-panel">
      <div role="tablist" aria-label="About this repository" className="flex shrink-0 gap-1 rounded-xl bg-muted p-1" onKeyDown={move}>
        {tabs.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => openTab(t.id)}
            className="min-h-11 flex-1 rounded-md px-1 text-sm font-semibold transition-colors hover:bg-accent aria-selected:bg-card aria-selected:shadow-sm dark:aria-selected:bg-secondary"
          >
            {t.label}
          </button>
        ))}
      </div>
      {part && (
        <div
          ref={details}
          tabIndex={-1}
          className="panel-body outline-none"
          onKeyDown={(e) => {
            if (e.key !== "Escape" || full) return;
            e.preventDefault();
            closePart();
          }}
        >
          <button type="button" className="-ml-2 mb-2 inline-flex min-h-11 items-center gap-1.5 sm:min-h-9 rounded-md px-2 text-sm font-semibold hover:bg-accent" onClick={closePart}>
            <ArrowLeft className="size-4" aria-hidden /> Back to {TABS.find((t) => t.id === tab)!.label}
          </button>
          <PartDetails key={part} />
        </div>
      )}
      {body("overview", <OverviewTab analysisId={analysisId} />)}
      {body("flows", <FlowsTab />)}
      {body("files", <FilesTab />)}
      {body("ask", <AskTab {...ask} />)}
    </section>
  );
}
