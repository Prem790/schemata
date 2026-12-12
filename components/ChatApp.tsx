"use client";

import { Loader2, PanelLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth/client";
import type { ConversationSummary } from "@/lib/db/store";
import type { SessionUser } from "@/lib/session";
import { useChat } from "@/lib/useGenerationStream";
import type { DiagramType } from "@/lib/uml/types";
import { AssistantMessage } from "./AssistantMessage";
import { Composer } from "./Composer";
import { EmptyState } from "./EmptyState";
import { Sidebar } from "./Sidebar";
import { UserMessage } from "./UserMessage";

export type Health = {
  ok: boolean;
  plantuml: boolean;
  llmConfigured: boolean;
  model: string;
  maxDiagrams: number;
  historyEnabled: boolean;
  db: boolean;
  sessionSecret: boolean;
};

const SIDEBAR_KEY = "uml-chat:sidebar";

/** Keeps ?c=<conversation id> in the address bar, so a reload reopens the same chat. */
function setUrlConversation(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("c", id);
  else url.searchParams.delete("c");
  window.history.replaceState(null, "", url);
}

export function ChatApp() {
  const [session, setSession] = useState<{ user: SessionUser | null; historyEnabled: boolean } | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [notFound, setNotFound] = useState(false);

  const refreshList = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations");
      if (res.ok) setConversations((await res.json()).conversations);
    } catch {}
  }, []);

  const { turns, running, loading, conversationId, send, stop, reset, load } = useChat({ onSaved: () => refreshList() });
  const [prompt, setPrompt] = useState("");
  const [types, setTypes] = useState<DiagramType[]>(["component", "sequence"]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [health, setHealth] = useState<Health | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  // Who is signed in; then their chats, and the chat named in the URL (if any).
  useEffect(() => {
    fetch("/api/session")
      .then((r) => r.json())
      .then((s) => setSession({ user: s.user ?? null, historyEnabled: !!s.historyEnabled }))
      .catch(() => setSession({ user: null, historyEnabled: false }));
    fetch("/api/health")
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    if (!session?.user) return;
    refreshList();
    const c = new URL(window.location.href).searchParams.get("c");
    if (c) open(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  useEffect(() => {
    if (session?.user) setUrlConversation(conversationId);
  }, [conversationId, session?.user]);

  // Remember whether the sidebar was open; start closed on small screens.
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(SIDEBAR_KEY);
    } catch {}
    setSidebarOpen(saved ? saved === "open" : window.innerWidth >= 768);
  }, []);
  const toggleSidebar = () =>
    setSidebarOpen((o) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, o ? "closed" : "open");
      } catch {}
      return !o;
    });

  // Follow new content while generating, unless the user has scrolled up to read.
  useEffect(() => {
    const el = threadRef.current;
    if (el && stickToBottom.current) el.scrollTo({ top: el.scrollHeight });
  }, [turns]);
  const onScroll = () => {
    const el = threadRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const open = async (id: string) => {
    setNotFound(false);
    stickToBottom.current = true;
    const loaded = await load(id);
    if (!loaded) {
      setNotFound(true);
      setUrlConversation(null);
    } else if (loaded.length) {
      // A follow-up usually wants the same diagrams again.
      setTypes(loaded[loaded.length - 1].types);
    }
  };
  const submit = () => {
    stickToBottom.current = true;
    setNotFound(false);
    send(prompt.trim(), types);
    setPrompt("");
  };
  const fillExample = (p: string, t: DiagramType[]) => {
    setPrompt(p);
    setTypes(t);
  };
  const newChat = () => {
    reset();
    setNotFound(false);
    setPrompt("");
  };
  const remove = async (id: string) => {
    if (!window.confirm("Delete this chat?")) return;
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" });
    if (res.ok) {
      if (id === conversationId) newChat();
      refreshList();
    }
  };
  const signOut = async () => {
    await authClient.signOut().catch(() => {});
    window.location.assign("/login");
  };

  const activeTitle = conversations?.find((c) => c.id === conversationId)?.title;
  // Header: the name of the design being worked on (latest reply's spec), else the saved chat name.
  const latestSpecTitle = [...turns].reverse().find((t) => t.stream.spec)?.stream.spec?.title;
  const title = latestSpecTitle ?? activeTitle ?? (turns.length ? "New design" : "New chat");
  const needsSignIn = session?.historyEnabled && !session.user;

  // Chats are saved per account, so a signed-out visitor goes to the sign-in page.
  useEffect(() => {
    if (needsSignIn) window.location.replace("/login");
  }, [needsSignIn]);
  if (needsSignIn) {
    return (
      <div className="flex h-dvh items-center justify-center text-sm text-zinc-500">
        <Loader2 size={16} className="mr-2 animate-spin" /> Opening sign-in…
      </div>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        open={sidebarOpen}
        onClose={toggleSidebar}
        onNewChat={newChat}
        user={session?.user ?? null}
        historyEnabled={session ? session.historyEnabled : null}
        conversations={conversations}
        activeId={conversationId}
        onSelect={open}
        onDelete={remove}
        onSignOut={signOut}
      />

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
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-zinc-500">
              <Loader2 size={16} className="mr-2 animate-spin" /> Opening chat…
            </div>
          ) : turns.length === 0 ? (
            <>
              {notFound && <p className="pt-6 text-center text-sm text-amber-600">That chat doesn't exist or was deleted.</p>}
              <EmptyState onPick={fillExample} />
            </>
          ) : (
            <div className="mx-auto w-full max-w-4xl space-y-8 px-4 py-8">
              {turns.map((t) => (
                <div key={t.id} className="space-y-5">
                  <UserMessage prompt={t.prompt} types={t.types} versionNo={turns.length > 1 ? t.versionNo : undefined} />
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
          placeholder={turns.length ? "Describe a change to this design, e.g. “add email alerts for high-impact gaps”…" : undefined}
        />
      </div>
    </div>
  );
}
