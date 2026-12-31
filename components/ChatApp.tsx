"use client";

import "./chat.css";
import { Menu, PanelLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { identify } from "@/lib/analytics/client";
import type { ConversationSummary } from "@/lib/db/store";
import { type GuestChatEntry, clearGuestChats, guestChatTitle, loadGuestChats, saveGuestChats } from "@/lib/guestChat";
import type { InputMode } from "@/lib/inputMode";
import { savePendingPrompt, takePendingPrompt } from "@/lib/pendingPrompt";
import type { SessionUser } from "@/lib/session";
import { useChat } from "@/lib/useGenerationStream";
import type { DiagramType } from "@/lib/uml/types";
import { BrandLoader } from "./BrandLoader";
import dynamic from "next/dynamic";
const AssistantMessage = dynamic(() => import("./AssistantMessage").then(m => m.AssistantMessage));
import { Composer } from "./Composer";
import { EmptyState } from "./EmptyState";
import { ChatSkeleton } from "./ReplyProgress";
import { Sidebar } from "./Sidebar";
import type { SignInReason } from "./SignInDialog";
const SignInDialog = dynamic(() => import("./SignInDialog").then(m => m.SignInDialog));
const DeleteChatDialog = dynamic(() => import("./DeleteChatDialog").then((m) => m.DeleteChatDialog));
import { useTurnstile } from "./Turnstile";
import { Button } from "./ui/button";
import { pushEntry, replaceEntry, useBackToClose } from "./useBackToClose";
import { UserMessage } from "./UserMessage";
import { VersionMenu, versionsOf } from "./VersionMenu";
const ShareButton = dynamic(() => import("./ExportMenus").then((m) => m.ShareButton));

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

/**
 * The history has one entry per design opened, so Back returns to the one before. A saved design is named in the
 * address (?c=<id>), which also lets a reload reopen it; a guest's design exists in this tab only, so it is named in
 * the entry's state and not in the address.
 */
const chatUrl = (saved: string | null) => (saved ? `/chat?c=${encodeURIComponent(saved)}` : "/chat");
const urlDesign = () => new URLSearchParams(window.location.search).get("c");
/** undefined: the entry doesn't say (the page was opened from outside). */
const entryGuestChat = () => (window.history.state as { guestChat?: string | null } | null)?.guestChat;
/** Names the open design in the current entry. */
function markSaved(id: string | null) {
  if (urlDesign() !== id) replaceEntry({}, chatUrl(id));
}
function markGuest(id: string | null) {
  if (entryGuestChat() !== id || urlDesign()) replaceEntry({ guestChat: id }, chatUrl(null));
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

  if (saved.size) toast.success(saved.size === 1 ? "Your guest design is saved to your account." : `${saved.size} guest designs saved to your account.`);
  if (expired) toast.error(expired === 1 ? "One guest design had expired, so it couldn't be saved." : `${expired} guest designs had expired, so they couldn't be saved.`);
  if (retry.length) toast.error("Some guest designs couldn't be saved right now. Reload the page to try again.");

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

/** `openId`: the saved design named in the address (?c=), opened as the page loads. */
export function ChatApp({ session, openId = null }: { session: { user: SessionUser | null; historyEnabled: boolean }; openId?: string | null }) {
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null);
  const [notFound, setNotFound] = useState(false);
  // Until the design in the address is here, the page shows its shape rather than an empty start.
  const [opening, setOpening] = useState(!!openId && !!session.user);
  // Guest mode: a visitor without an account on a server with accounts. Their chat stays in this tab.
  const guest = !!session?.historyEnabled && !session.user;
  const [guestInfo, setGuestInfo] = useState<GuestInfo | null>(null);
  const [signIn, setSignIn] = useState<SignInReason | null>(null);
  /** A guest followed the address of a saved design, which only its account can open. */
  const [locked, setLocked] = useState(!!openId && guest);
  const guestReady = useRef(false);
  /** The chats kept in this tab are on the page, so saving can't overwrite them with an empty list. */
  const [guestLoaded, setGuestLoaded] = useState(false);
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
      toast.error("Couldn't load your designs. Reload the page to try again.", { id: "chats-load" });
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
  const [types, setTypes] = useState<DiagramType[]>([]);
  const [mode, setMode] = useState<InputMode>("design");
  // The version on screen: the last one whose message has scrolled up to the reading line.
  const [reading, setReading] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // Phones and small tablets: the sidebar is a drawer, closed until asked for.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toDelete, setToDelete] = useState<ConversationSummary | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  // Who is signed in; then their chats, and the chat named in the URL (if any).
  useEffect(() => {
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
    // From the address itself: after Back from another page, `openId` can be the design this page first opened with.
    const wanted = urlDesign();
    (async () => {
      // Just signed in from guest mode: every guest chat is saved to the account, and the one in use is opened.
      if (hasGuestChatsToSave()) setBusy("Saving your guest designs");
      const imported = await saveGuestChatsToAccount();
      if (cancelled) return;
      if (imported) {
        if (!wanted) await open(imported);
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
      if (wanted) await open(wanted);
    })().finally(() => setOpening(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  useEffect(() => {
    if (session?.user && conversationId) markSaved(conversationId);
  }, [conversationId, session?.user]);
  useEffect(() => {
    if (guest && guestActive) markGuest(guestActive);
  }, [guest, guestActive]);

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
    // A guest who followed a saved design's address is asked to log in; after Back, the entry says which chat it had.
    const link = !!urlDesign() && !pending;
    setLocked(link);
    const entry = entryGuestChat();
    const active = saved.chats.find((c) => c.id === (entry === undefined ? saved.activeId : entry));
    if (active && !pending && !link) {
      restore(active.turns, active.token);
      setGuestActive(active.id);
      if (active.turns.length) setTypes(active.turns[active.turns.length - 1].types);
    }
    guestReady.current = true;
    setGuestLoaded(true);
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
    if (guest && guestLoaded) saveGuestChats({ chats: guestChats, activeId: guestActive });
  }, [guest, guestLoaded, guestChats, guestActive]);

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
  // The drawer is for small screens only: close it if the window grows past that.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 768px)");
    const onChange = () => wide.matches && setDrawerOpen(false);
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, []);

  // A new message goes to the top of the page, with its reply filling in below it; so does the last one of a reopened
  // design. Nothing scrolls by itself after that.
  const lastTurn = turns.at(-1)?.id;
  useEffect(() => {
    if (lastTurn) document.getElementById(`turn-${lastTurn}`)?.scrollIntoView({ block: "start" });
  }, [lastTurn]);
  const versions = versionsOf(turns);
  const onScroll = () => {
    const el = threadRef.current;
    if (!el) return;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (versions.length < 2) return;
    const line = el.getBoundingClientRect().top + el.clientHeight / 3;
    const passed = versions.filter((v) => (document.getElementById(`turn-${v.id}`)?.getBoundingClientRect().top ?? Infinity) <= line);
    setReading((left < 8 ? versions.at(-1) : (passed.at(-1) ?? versions[0]))!.id);
  };
  // A new or reopened design starts at its newest version.
  const newest = versions.at(-1)?.id ?? null;
  useEffect(() => setReading(newest), [newest]);
  /** Goes to a version's message, and moves the keyboard there too. */
  const goToVersion = (id: string) => {
    const el = document.getElementById(`turn-${id}`);
    if (!el) return;
    el.scrollIntoView({ block: "start", behavior: "smooth" });
    el.focus({ preventScroll: true });
  };

  const open = async (id: string) => {
    setNotFound(false);
    const loaded = await load(id);
    if (loaded === undefined) return; // something else was opened meanwhile
    if (!loaded) {
      reset();
      setNotFound(true);
      markSaved(null);
    } else if (loaded.length) {
      // A follow-up usually wants the same diagrams again.
      setTypes(loaded[loaded.length - 1].types);
    }
  };
  const start = (text: string, wanted: DiagramType[]) => {
    if (guest && guestInfo?.remaining === 0) {
      savePendingPrompt({ prompt: text, types: wanted });
      setSignIn("limit");
      return;
    }
    setNotFound(false);
    setLocked(false);
    if (guest && !guestActiveRef.current) setGuestActive(crypto.randomUUID());
    send(text, wanted);
  };
  const submit = () => {
    start(prompt.trim(), types);
    if (!(guest && guestInfo?.remaining === 0)) setPrompt("");
  };
  const fillExample = (p: string, t: DiagramType[]) => {
    setMode("design");
    setPrompt(p);
    setTypes(t.slice(0, max ?? 4));
    setTimeout(() => document.querySelector<HTMLTextAreaElement>("#prompt")?.focus());
  };
  /** An empty page, without touching the history. */
  const clear = () => {
    reset();
    if (guest) setGuestActive(null); // the earlier guest chats stay in the list
    setNotFound(false);
    setLocked(false);
    setPrompt("");
    setTypes([]);
    setMode("design");
  };
  const newChat = () => {
    if (guest) {
      if (guestActiveRef.current || urlDesign()) pushEntry({ guestChat: null }, chatUrl(null));
    } else if (conversationId || urlDesign()) pushEntry({}, chatUrl(null));
    clear();
  };
  const openSaved = (id: string) => {
    if (id === urlDesign() && id === conversationId) return;
    if (id !== urlDesign()) pushEntry({}, chatUrl(id));
    void open(id);
  };
  /** Guests: reopen one of the chats kept in this tab. */
  const openGuestChat = (id: string) => {
    if (id !== guestActiveRef.current && guestChats.some((c) => c.id === id)) pushEntry({ guestChat: id }, chatUrl(null));
    showGuestChat(id);
  };
  const showGuestChat = (id: string) => {
    const chat = guestChats.find((c) => c.id === id);
    if (!chat || id === guestActiveRef.current) return;
    reset();
    restore(chat.turns, chat.token);
    setGuestActive(id);
    if (chat.turns.length) setTypes(chat.turns[chat.turns.length - 1].types);
    setNotFound(false);
    setLocked(false);
  };
  // Back and Forward: show the design that entry names.
  const onHistory = () => {
    if (window.location.pathname !== "/chat") return;
    if (guest) {
      const id = entryGuestChat() ?? null;
      if (id === guestActiveRef.current) return;
      if (id && guestChats.some((c) => c.id === id)) showGuestChat(id);
      else clear();
      return;
    }
    const id = urlDesign();
    if (!loading && id === conversationId) return;
    if (id) void open(id);
    else clear();
  };
  const onHistoryRef = useRef(onHistory);
  onHistoryRef.current = onHistory;
  useEffect(() => {
    const listener = () => onHistoryRef.current();
    window.addEventListener("popstate", listener);
    return () => window.removeEventListener("popstate", listener);
  }, []);
  useBackToClose(drawerOpen, () => setDrawerOpen(false));
  /** Deletes a chat once confirmed in the dialog. */
  const remove = async (id: string) => {
    if (guest) {
      setGuestChats((prev) => prev.filter((c) => c.id !== id));
      if (id === guestActiveRef.current) {
        clear();
        markGuest(null);
      }
      toast.success("Design deleted");
      return;
    }
    const res = await fetch(`/api/conversations/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return void toast.error("Couldn't delete the design. Try again.");
    if (id === conversationId) {
      clear();
      markSaved(null);
    }
    refreshList();
    toast.success("Design deleted");
  };
  // The account menu signs out and goes home; meanwhile the page shows why it's waiting.
  const signOut = () => setBusy("Signing you out");

  // Ctrl+K (Cmd+K on a Mac): new chat, from anywhere in the app.
  const newChatRef = useRef(newChat);
  newChatRef.current = newChat;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        newChatRef.current();
        setDrawerOpen(false);
        // After the bar has switched back to designing, if it was on repositories.
        setTimeout(() => document.querySelector<HTMLTextAreaElement>("#prompt")?.focus());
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
  const title = latestSpecTitle ?? activeTitle ?? "New design";
  // The browser tab is named after the design, so several can be told apart.
  const tabTitle = turns.length ? title : "Designer";
  useEffect(() => {
    document.title = `${tabTitle} · Schemata`;
  }, [tabTitle]);
  const askToSignIn = () => setSignIn(locked ? "open" : turns.length ? "save" : "account");
  // No number until the server has said: 4 for guests, more once signed in.
  const max = guest ? (guestInfo?.maxDiagrams ?? null) : (health?.maxDiagrams ?? null);
  const shown = turns.find((t) => t.id === reading) ?? turns.at(-1);
  const canShare = !!shown?.versionId && !shown.stream.running && shown.stream.cards.some((c) => c.phase === "done");

  if (busy) return <BrandLoader label={busy} />;

  return (
    <div className="chat flex h-dvh overflow-hidden">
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
        onSelect={guest ? openGuestChat : openSaved}
        onDelete={setToDelete}
        onSignOut={signOut}
        guest={guest}
        onSignIn={askToSignIn}
      />

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="mx-auto flex min-h-16 w-full max-w-[1152px] shrink-0 items-center gap-2 px-2 md:px-4">
          <button type="button" onClick={() => setDrawerOpen(true)} className="icon-btn md:hidden" aria-label="Designs and repositories">
            <Menu size={20} />
          </button>
          {!sidebarOpen && (
            <button type="button" onClick={toggleSidebar} className="icon-btn max-md:hidden" title="Open sidebar" aria-label="Open sidebar">
              <PanelLeft size={18} />
            </button>
          )}
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight sm:text-xl">{title}</h1>
          <VersionMenu versions={versions} current={reading} onPick={goToVersion} />
          {canShare && <ShareButton key={shown!.versionId} versionId={shown!.versionId!} className="font-semibold max-sm:hidden" />}
        </header>

        {guest && (
          <div className="mx-auto w-full max-w-[1152px] shrink-0 px-3 md:px-4">
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-1 text-xs max-md:min-h-11">
              <p>
                {guestInfo ? `${guestInfo.remaining} of ${guestInfo.limit} free designs left today.` : "Guest mode."} Designs aren&apos;t saved.
              </p>
              <button type="button" onClick={askToSignIn} className="min-h-8 shrink-0 rounded-sm font-semibold text-link hover:underline max-md:min-h-11">
                Sign in to save
              </button>
            </div>
          </div>
        )}

        <div ref={threadRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
          {loading || opening ? (
            <ChatSkeleton />
          ) : turns.length === 0 ? (
            <>
              {notFound && (
                <p role="alert" className="pt-6 text-center text-sm text-warning">
                  That design doesn&apos;t exist or was deleted.
                </p>
              )}
              {locked && (
                <div role="status" className="mx-auto mt-6 flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-xl border bg-card px-4 py-3 text-sm">
                  <p>This address opens a saved design. Log in to the account it belongs to.</p>
                  <Button type="button" variant="secondary" onClick={() => setSignIn("open")} className="max-md:h-11">
                    Log in
                  </Button>
                </div>
              )}
              <EmptyState onPick={fillExample} />
            </>
          ) : (
            <div className="mx-auto w-full max-w-[1152px] space-y-10 px-3 py-6 md:px-4">
              {turns.map((t, i) => (
                <section key={t.id} id={`turn-${t.id}`} tabIndex={-1} aria-label={`Message ${i + 1}`} className="scroll-mt-2 space-y-5 outline-none">
                  <UserMessage prompt={t.prompt} types={t.stream.answer ? [] : t.types} />
                  <AssistantMessage turn={t} onRetry={running ? undefined : start} />
                </section>
              ))}
            </div>
          )}
        </div>

        {/* Guests: the bot check. Invisible unless Cloudflare asks for a click. */}
        {guest && <div ref={turnstile.ref} className="flex justify-center px-4" />}

        <Composer
          className="mx-auto max-w-[1152px] shrink-0 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 md:px-4"
          mode={mode}
          setMode={setMode}
          prompt={prompt}
          setPrompt={setPrompt}
          types={types}
          setTypes={setTypes}
          max={max}
          running={running}
          onSend={submit}
          onStop={stop}
          placeholder={turns.length ? "Describe a change" : undefined}
        />
      </main>

      {toDelete && (
        <DeleteChatDialog
          title={toDelete.title}
          guest={guest}
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            remove(toDelete.id);
            setToDelete(null);
          }}
        />
      )}

      {signIn && <SignInDialog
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
      />}
    </div>
  );
}
