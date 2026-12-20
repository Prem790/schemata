"use client";

import { PanelLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { identify } from "@/lib/analytics/client";
import type { ConversationSummary } from "@/lib/db/store";
import { type GuestChatEntry, clearGuestChats, guestChatTitle, loadGuestChats, saveGuestChats } from "@/lib/guestChat";
import { savePendingPrompt, takePendingPrompt } from "@/lib/pendingPrompt";
import type { SessionUser } from "@/lib/session";
import { useChat } from "@/lib/useGenerationStream";
import type { DiagramType } from "@/lib/uml/types";
import { BrandLoader } from "./BrandLoader";
import { AssistantMessage } from "./AssistantMessage";
import { Composer } from "./Composer";
import { EmptyState } from "./EmptyState";
import { Sidebar } from "./Sidebar";
import { SignInDialog } from "./SignInDialog";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { useTurnstile } from "./Turnstile";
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

/** Whether this tab has guest chats with designs in them (worth saving to an account). */
function hasGuestChatsToSave(): boolean {
  return loadGuestChats().chats.some((c) => c.token);
}

/**
 * After signing in: saves every chat this tab had in guest mode to the account, oldest first (so the newest is on top).
 * Returns the conversation to open: the one the guest was in (where a waiting message should run), else the newest.
 */
async function importGuestChats(): Promise<string | null> {
  const { chats, activeId } = loadGuestChats();
  const toSave = chats.filter((c) => c.token).sort((a, b) => a.updatedAt - b.updatedAt);
  if (!toSave.length) {
    clearGuestChats(); // nothing was generated, so there is nothing to keep
    return null;
  }
  const saved = new Map<string, string>();
  const retry: GuestChatEntry[] = [];
  let expired = 0;
  for (const chat of toSave) {
    try {
      const res = await fetch("/api/guest/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guest_state: chat.token }),
      });
      if (res.ok) saved.set(chat.id, ((await res.json()) as { conversation_id: string }).conversation_id);
      else if (res.status === 400) expired++;
      else retry.push(chat);
    } catch {
      retry.push(chat); // network: keep it and try again next load
    }
  }
  if (retry.length) saveGuestChats({ chats: retry, activeId: null });
  else clearGuestChats();

  if (saved.size) toast.success(saved.size === 1 ? "Your guest chat is saved to your account." : `${saved.size} guest chats saved to your account.`);
  if (expired) toast.error(expired === 1 ? "One guest chat had expired, so it couldn't be saved." : `${expired} guest chats had expired, so they couldn't be saved.`);
  if (retry.length) toast.error("Some guest chats couldn't be saved right now. Reload the page to try again.");

  return (activeId && saved.get(activeId)) || [...saved.values()].at(-1) || null;
}

/**
 * One save at a time: the effect that calls this can run twice (React Strict Mode in development, or `session`
 * changing), and two runs would import the same guest chats twice. A second call gets the first call's promise.
 */
let saving: Promise<string | null> | null = null;
function saveGuestChatsToAccount(): Promise<string | null> {
  return (saving ??= importGuestChats().finally(() => {
    saving = null;
  }));
}

type GuestInfo = { remaining: number; limit: number; maxDiagrams: number; siteKey: string | null };

export function ChatApp() {
  const [session, setSession] = useState<{ user: SessionUser | null; historyEnabled: boolean } | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [notFound, setNotFound] = useState(false);
  // Guest mode: a visitor without an account on a server with accounts. Their chat stays in this tab.
  const guest = !!session?.historyEnabled && !session.user;
  const [guestInfo, setGuestInfo] = useState<GuestInfo | null>(null);
  const [signIn, setSignIn] = useState<"limit" | "save" | null>(null);
  const guestReady = useRef(false);
  // A guest's chats (kept in this tab) and which one is open; a new chat has no id until its first message.
  const [guestChats, setGuestChats] = useState<GuestChatEntry[]>([]);
  const [guestActive, setGuestActiveState] = useState<string | null>(null);
  const guestActiveRef = useRef<string | null>(null);
  const setGuestActive = (id: string | null) => {
    guestActiveRef.current = id;
    setGuestActiveState(id);
  };
  /** A full-screen wait with its reason (saving guest chats after sign-in, signing out). */
  const [busy, setBusy] = useState<string | null>(null);
  const turnstile = useTurnstile(guest ? (guestInfo ? guestInfo.siteKey : undefined) : null);

  const refreshList = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations");
      if (!res.ok) throw new Error(String(res.status));
      setConversations((await res.json()).conversations);
    } catch {
      // Show an empty list rather than loading forever; the next save or reload tries again.
      setConversations((c) => c ?? []);
      toast.error("Couldn't load your chats. Reload the page to try again.", { id: "chats-load" });
    }
  }, []);

  const { turns, running, loading, conversationId, send, stop, reset, load, restore, guestToken } = useChat({
    onSaved: () => refreshList(),
    guest,
    getBotToken: turnstile.getToken,
    onGuestState: (s) => setGuestInfo((g) => (g && s.remaining !== null ? { ...g, remaining: s.remaining } : g)),
    onSignInNeeded: (p) => {
      // Out of free designs: keep the message, and run it once they've signed in.
      savePendingPrompt(p);
      setGuestInfo((g) => (g ? { ...g, remaining: 0 } : g));
      setSignIn("limit");
    },
  });
  const [prompt, setPrompt] = useState("");
  const [types, setTypes] = useState<DiagramType[]>(["component", "sequence"]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // Phones and small tablets: the sidebar is a drawer, closed until asked for.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toDelete, setToDelete] = useState<ConversationSummary | null>(null);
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
    identify(session.user.id);
    refreshList();
    let cancelled = false;
    (async () => {
      // Just signed in from guest mode: every guest chat is saved to the account, and the one in use is opened.
      if (hasGuestChatsToSave()) setBusy("Saving your guest chats…");
      const imported = await saveGuestChatsToAccount();
      if (cancelled) return;
      if (imported) {
        await open(imported);
        refreshList();
      }
      setBusy(null);
      // A prompt waiting for sign-in (typed on the landing page, or the one that hit the guest limit) runs now,
      // in the chat it was typed in if that chat was saved, otherwise in a new chat.
      const pending = takePendingPrompt();
      if (pending) {
        setTypes(pending.types);
        send(pending.prompt, pending.types);
        return;
      }
      const c = imported ? null : new URL(window.location.href).searchParams.get("c");
      if (c) open(c);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  useEffect(() => {
    if (session?.user) setUrlConversation(conversationId);
  }, [conversationId, session?.user]);

  // Guest mode: free designs left and the bot-check key; the chat kept in this tab; then a prompt from the landing page.
  useEffect(() => {
    if (!guest) return;
    fetch("/api/guest/usage")
      .then((r) => r.json())
      .then((u) => {
        if (u.guestMode) setGuestInfo({ remaining: u.remaining, limit: u.limit, maxDiagrams: u.maxDiagrams, siteKey: u.turnstileSiteKey ?? null });
      })
      .catch(() => {});
    const saved = loadGuestChats();
    setGuestChats(saved.chats);
    const pending = takePendingPrompt();
    const active = saved.chats.find((c) => c.id === saved.activeId);
    if (active && !pending) {
      restore(active.turns, active.token);
      setGuestActive(active.id);
      if (active.turns.length) setTypes(active.turns[active.turns.length - 1].types);
    }
    guestReady.current = true;
    if (pending) {
      // A prompt from the landing page starts a new chat.
      setGuestActive(crypto.randomUUID());
      setTypes(pending.types);
      send(pending.prompt, pending.types);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guest]);

  // After each answer, file the open guest chat in the list (newest first); the list lives in this tab only.
  useEffect(() => {
    const id = guestActiveRef.current;
    if (!guest || !guestReady.current || running || !id || !turns.length) return;
    const token = guestToken();
    setGuestChats((prev) => {
      const old = prev.find((c) => c.id === id);
      // Only a new message moves a chat to the top; just reopening it doesn't.
      const changed = !old || old.turns.length !== turns.length || old.token !== token;
      const entry = { id, title: guestChatTitle(turns), turns, token, updatedAt: changed ? Date.now() : old.updatedAt };
      return [entry, ...prev.filter((c) => c.id !== id)].sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, [guest, running, turns, guestToken]);

  useEffect(() => {
    if (guest && guestReady.current) saveGuestChats({ chats: guestChats, activeId: guestActive });
  }, [guest, guestChats, guestActive]);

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
  const showSidebar = () => (window.innerWidth < 768 ? setDrawerOpen(true) : toggleSidebar());
  // The drawer is for small screens only: close it if the window grows past that.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 768px)");
    const onChange = () => wide.matches && setDrawerOpen(false);
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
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
    if (guest && guestInfo?.remaining === 0) {
      savePendingPrompt({ prompt: prompt.trim(), types });
      setSignIn("limit");
      return;
    }
    stickToBottom.current = true;
    setNotFound(false);
    if (guest && !guestActiveRef.current) setGuestActive(crypto.randomUUID());
    send(prompt.trim(), types);
    setPrompt("");
  };
  const fillExample = (p: string, t: DiagramType[]) => {
    setPrompt(p);
    setTypes(t);
  };
  const newChat = () => {
    reset();
    if (guest) setGuestActive(null); // the earlier guest chats stay in the list
    setNotFound(false);
    setPrompt("");
  };
  /** Guests: reopen one of the chats kept in this tab. */
  const openGuestChat = (id: string) => {
    const chat = guestChats.find((c) => c.id === id);
    if (!chat || id === guestActiveRef.current) return;
    reset();
    restore(chat.turns, chat.token);
    setGuestActive(id);
    if (chat.turns.length) setTypes(chat.turns[chat.turns.length - 1].types);
    setNotFound(false);
    stickToBottom.current = true;
  };
  /** Deletes a chat once confirmed in the dialog. */
  const remove = async (id: string) => {
    if (guest) {
      setGuestChats((prev) => prev.filter((c) => c.id !== id));
      if (id === guestActiveRef.current) newChat();
      toast.success("Chat deleted");
      return;
    }
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return void toast.error("Couldn't delete the chat. Try again.");
    if (id === conversationId) newChat();
    refreshList();
    toast.success("Chat deleted");
  };
  // The account menu signs out and goes home; meanwhile the page shows why it's waiting.
  const signOut = () => setBusy("Signing you out…");

  // Ctrl+K (Cmd+K on a Mac): new chat, from anywhere in the app.
  const newChatRef = useRef(newChat);
  newChatRef.current = newChat;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        newChatRef.current();
        setDrawerOpen(false);
        document.querySelector<HTMLTextAreaElement>("#prompt")?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const activeTitle = guest ? undefined : conversations?.find((c) => c.id === conversationId)?.title;
  // Guests' chats, shaped like saved ones for the sidebar.
  const guestList: ConversationSummary[] = guestChats.map((c) => ({
    id: c.id,
    title: c.title,
    updatedAt: new Date(c.updatedAt).toISOString(),
    versions: c.turns.length,
  }));
  // Header: the name of the design being worked on (latest reply's spec), else the saved chat name.
  const latestSpecTitle = [...turns].reverse().find((t) => t.stream.spec)?.stream.spec?.title;
  const title = latestSpecTitle ?? activeTitle ?? (turns.length ? "New design" : "New chat");

  // Until we know who this is (signed in or a guest), and while guest chats are being saved, show the loader.
  if (!session) return <BrandLoader label="Opening Schemata…" />;
  if (busy) return <BrandLoader label={busy} />;

  return (
    <div className="flex h-dvh overflow-hidden">
      <Sidebar
        open={sidebarOpen}
        onClose={toggleSidebar}
        drawerOpen={drawerOpen}
        onDrawerChange={setDrawerOpen}
        onNewChat={newChat}
        user={session?.user ?? null}
        historyEnabled={session ? session.historyEnabled : null}
        conversations={guest ? guestList : conversations}
        activeId={guest ? guestActive : conversationId}
        onSelect={guest ? openGuestChat : open}
        onDelete={setToDelete}
        onSignOut={signOut}
        guest={guest}
        onSignIn={() => setSignIn("save")}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-200/70 px-3 dark:border-zinc-800">
          <button onClick={showSidebar} className={`icon-btn ${sidebarOpen ? "md:hidden" : ""}`} title="Open sidebar" aria-label="Open sidebar">
            <PanelLeft size={18} />
          </button>
          <h1 className="truncate text-sm font-medium">{title}</h1>
        </header>

        {guest && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-muted/60 px-4 py-2 text-xs">
            <p>
              <span className="font-medium">Guest mode:</span> chats aren&apos;t saved ·{" "}
              {guestInfo ? `${guestInfo.remaining} of ${guestInfo.limit} free designs left` : "checking your free designs…"}
            </p>
            <button type="button" onClick={() => setSignIn("save")} className="shrink-0 font-medium text-primary hover:underline">
              Sign in to save
            </button>
          </div>
        )}

        <div ref={threadRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
          {loading ? (
            <BrandLoader variant="inline" label="Opening your chat…" />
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

        {/* Guests: the bot check. Invisible unless Cloudflare asks for a click. */}
        {guest && <div ref={turnstile.ref} className="flex justify-center px-4" />}

        <Composer
          prompt={prompt}
          setPrompt={setPrompt}
          types={types}
          setTypes={setTypes}
          max={guest ? (guestInfo?.maxDiagrams ?? 4) : (health?.maxDiagrams ?? 6)}
          running={running}
          onSend={submit}
          onStop={stop}
          placeholder={turns.length ? "Describe a change to this design, e.g. “add email alerts for high-impact gaps”…" : undefined}
        />
      </div>

      <Dialog open={toDelete !== null} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this chat?</DialogTitle>
            <DialogDescription>
              “{toDelete?.title}” and its diagrams will be deleted{guest ? "" : ", and any share links to it will stop working"}. This can't be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setToDelete(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              autoFocus
              onClick={() => {
                if (toDelete) remove(toDelete.id);
                setToDelete(null);
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <SignInDialog
        reason={signIn}
        onClose={() => {
          // Closed without signing in: put the waiting message back in the box instead of losing it.
          const pending = takePendingPrompt();
          if (pending) {
            setPrompt(pending.prompt);
            setTypes(pending.types);
          }
          setSignIn(null);
        }}
      />
    </div>
  );
}
