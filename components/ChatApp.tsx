"use client";

import { PanelLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useChat } from "@/lib/useGenerationStream";
import type { DiagramType } from "@/lib/uml/types";
import { AssistantMessage } from "./AssistantMessage";
import { Composer } from "./Composer";
import { EmptyState } from "./EmptyState";
import { Sidebar } from "./Sidebar";
import { UserMessage } from "./UserMessage";

export type Health = { ok: boolean; plantuml: boolean; llmConfigured: boolean; model: string; maxDiagrams: number };

const SIDEBAR_KEY = "uml-chat:sidebar";

export function ChatApp() {
  const { turns, running, send, stop, reset } = useChat();
  const [prompt, setPrompt] = useState("");
  const [types, setTypes] = useState<DiagramType[]>(["component", "sequence"]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [health, setHealth] = useState<Health | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  // Remember whether the sidebar was open; start closed on small screens.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(SIDEBAR_KEY);
    } catch {}
    setSidebarOpen(saved ? saved === "open" : window.innerWidth >= 768);
  }, []);
  const toggleSidebar = () =>
    setSidebarOpen((open) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, open ? "closed" : "open");
      } catch {}
      return !open;
    });

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  // Follow new content while generating, unless the user has scrolled up to read.
  useEffect(() => {
    const el = threadRef.current;
    if (el && stickToBottom.current) el.scrollTo({ top: el.scrollHeight });
  }, [turns]);
  const onScroll = () => {
    const el = threadRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const submit = () => {
    stickToBottom.current = true;
    send(prompt.trim(), types);
    setPrompt("");
  };
  const fillExample = (p: string, t: DiagramType[]) => {
    setPrompt(p);
    setTypes(t);
  };
  const newChat = () => {
    reset();
    setPrompt("");
  };

  const title = turns[0]?.stream.spec?.title ?? (turns.length ? "Designing…" : "New chat");

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar open={sidebarOpen} onClose={toggleSidebar} onNewChat={newChat} onPick={fillExample} health={health} />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200/70 px-3 dark:border-zinc-800">
          {!sidebarOpen && (
            <button onClick={toggleSidebar} className="icon-btn" title="Open sidebar" aria-label="Open sidebar">
              <PanelLeft size={18} />
            </button>
          )}
          <h1 className="truncate text-sm font-medium">{title}</h1>
        </header>

        <div ref={threadRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
          {turns.length === 0 ? (
            <EmptyState onPick={fillExample} />
          ) : (
            <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-8">
              {turns.map((t) => (
                <div key={t.id} className="space-y-5">
                  <UserMessage prompt={t.prompt} types={t.types} />
                  <AssistantMessage turn={t} />
                </div>
              ))}
            </div>
          )}
        </div>

        <Composer
          prompt={prompt}
          setPrompt={setPrompt}
          types={types}
          setTypes={setTypes}
          max={health?.maxDiagrams ?? 6}
          running={running}
          onSend={submit}
          onStop={stop}
        />
      </div>
    </div>
  );
}
