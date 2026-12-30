"use client";

import { MessageSquare, PanelLeftClose, Search, SquarePen, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { ConversationSummary } from "@/lib/db/store";
import type { SessionUser } from "@/lib/session";
import { AccountMenu } from "./AccountMenu";
import { LegalLinks } from "./LegalPage";
import { Logo } from "./Logo";
import { ThemeToggle } from "./theme";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";

function groupByDate(items: ConversationSummary[]) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const day = 86_400_000;
  const groups: { name: string; items: ConversationSummary[] }[] = [
    { name: "Today", items: [] },
    { name: "Yesterday", items: [] },
    { name: "Previous 7 days", items: [] },
    { name: "Older", items: [] },
  ];
  for (const c of items) {
    const t = new Date(c.updatedAt).getTime();
    const i = t >= startOfToday.getTime() ? 0 : t >= startOfToday.getTime() - day ? 1 : t >= startOfToday.getTime() - 7 * day ? 2 : 3;
    groups[i].items.push(c);
  }
  return groups.filter((g) => g.items.length);
}

/** Searching saved chats asks the server (titles and every prompt); a guest's chats are filtered here by title. */
function useSearch(query: string, local: ConversationSummary[] | null, onServer: boolean, listVersion: unknown) {
  const [results, setResults] = useState<ConversationSummary[] | null>(null);
  const q = query.trim();
  useEffect(() => {
    if (!q || !onServer) return setResults(null);
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/conversations?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((b) => b && setResults(b.conversations))
        .catch(() => {});
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, onServer, listVersion]);
  if (!q) return { searching: false, items: local };
  if (onServer) return { searching: true, items: results };
  const lower = q.toLowerCase();
  return { searching: true, items: local?.filter((c) => c.title.toLowerCase().includes(lower)) ?? null };
}

type Props = {
  /** Open beside the chat on wide screens. */
  open: boolean;
  onClose: () => void;
  /** Open as a drawer on small screens. */
  drawerOpen: boolean;
  onDrawerChange: (open: boolean) => void;
  onNewChat: () => void;
  user: SessionUser | null;
  /** null while the page is still asking the server. */
  historyEnabled: boolean | null;
  conversations: ConversationSummary[] | null;
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (c: ConversationSummary) => void;
  onSignOut: () => void;
  /** A visitor without an account: chats kept in this tab, and a way to sign in. */
  guest?: boolean;
  onSignIn?: () => void;
};

/** Chats, search, and the account menu. A column on wide screens; a drawer from the left on phones and small tablets. */
export function Sidebar(props: Props) {
  const { open, drawerOpen, onDrawerChange } = props;
  return (
    <>
      {open && (
        <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-card  md:flex">
          <SidebarBody {...props} inDrawer={false} />
        </aside>
      )}
      <Sheet open={drawerOpen} onOpenChange={onDrawerChange}>
        <SheetContent side="left" showCloseButton={false} className="w-[85vw] max-w-xs gap-0 bg-card p-0  pb-[env(safe-area-inset-bottom)] md:hidden">
          <SheetTitle className="sr-only">Chats</SheetTitle>
          <SheetDescription className="sr-only">Your chats, search and account.</SheetDescription>
          <SidebarBody {...props} inDrawer />
        </SheetContent>
      </Sheet>
    </>
  );
}

function SidebarBody({
  onClose,
  onDrawerChange,
  onNewChat,
  user,
  historyEnabled,
  conversations,
  activeId,
  onSelect,
  onDelete,
  onSignOut,
  guest = false,
  onSignIn,
  inDrawer,
}: Props & { inDrawer: boolean }) {
  const [query, setQuery] = useState("");
  const { searching, items } = useSearch(query, conversations, !guest && !!user, conversations);
  const close = () => (inDrawer ? onDrawerChange(false) : onClose());
  const afterPick = () => inDrawer && onDrawerChange(false);
  const canSearch = !!historyEnabled && (conversations?.length ?? 0) > 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center justify-between px-3">
        {/* The home page. A full page load, so the open chat is closed. */}
        <a href="/" className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:opacity-80" aria-label="Schemata home">
          <Logo size={22} />
          <span className="text-sm font-semibold tracking-tight">Schemata</span>
        </a>
        <button onClick={close} className="icon-btn" title={inDrawer ? "Close" : "Close sidebar"} aria-label={inDrawer ? "Close chats" : "Close sidebar"}>
          {inDrawer ? <X size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>

      <div className="space-y-1 px-2">
        <button
          onClick={() => {
            onNewChat();
            afterPick();
          }}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-accent"
        >
          <SquarePen size={16} /> New chat
          <kbd className="ml-auto hidden text-xs text-muted-foreground md:inline">Ctrl K</kbd>
        </button>
        {canSearch && (
          <label className="flex items-center gap-2 rounded-lg border border-input bg-background px-2 focus-within:ring-2 focus-within:ring-ring/50">
            <Search size={14} className="shrink-0 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && query && (e.stopPropagation(), setQuery(""))}
              placeholder="Search chats"
              aria-label="Search chats"
              maxLength={100}
              className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} className="text-muted-foreground hover:text-foreground" aria-label="Clear search">
                <X size={14} />
              </button>
            )}
          </label>
        )}
      </div>

      <nav className="mt-3 min-h-0 flex-1 overflow-y-auto px-2" aria-label="Chat history">
        {guest && (
          <p className="mb-3 px-2 text-xs leading-5 text-muted-foreground">
            Guest chats stay in this tab only and are gone when you close it. Sign in to keep them.
          </p>
        )}
        {guest && conversations?.length === 0 ? null : historyEnabled === false ? (
          <p className="px-2 text-xs text-muted-foreground">History is off on this server. Set DATABASE_URL to save chats.</p>
        ) : historyEnabled === null || items === null ? (
          <div className="space-y-2 px-2" aria-label="Loading chats">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-6 animate-pulse rounded bg-skeleton" style={{ width: `${90 - i * 12}%` }} />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="px-2 text-xs text-muted-foreground">
            {searching ? `No chats match “${query.trim()}”.` : "No chats yet. Describe a system below and your designs will appear here."}
          </p>
        ) : (
          groupByDate(items).map((g) => (
            <div key={g.name} className="mb-4">
              <p className="px-2 pb-1 text-xs font-medium text-muted-foreground">{g.name}</p>
              {g.items.map((c) => (
                <div
                  key={c.id}
                  className={`group relative flex items-center rounded-lg transition-colors ${c.id === activeId ? "bg-signal text-signal-ink dark:bg-signal/15" : "text-foreground/85 hover:bg-accent/70"}`}
                >
                  <button
                    onClick={() => {
                      onSelect(c.id);
                      afterPick();
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm ${c.id === activeId ? "font-semibold" : ""}`}
                    title={c.title}
                    aria-current={c.id === activeId ? "page" : undefined}
                  >
                    <MessageSquare size={14} className="shrink-0 text-muted-foreground" />
                    <span className="truncate">{c.title}</span>
                    {c.versions > 1 && <span className="shrink-0 text-xs text-muted-foreground">v{c.versions}</span>}
                  </button>
                  {/* Shown on hover, on keyboard focus, and always on touch screens. */}
                  <button
                    onClick={() => onDelete(c)}
                    className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                    title="Delete chat"
                    aria-label={`Delete ${c.title}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          ))
        )}
      </nav>

      <div className="shrink-0 border-t border-border px-2 py-2">
        {guest && onSignIn && (
          <button
            type="button"
            onClick={onSignIn}
            className="mb-1 w-full rounded-lg bg-secondary px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Sign in or sign up
          </button>
        )}
        {user && <AccountMenu user={user} variant="sidebar" onSignOut={onSignOut} showChatsLink={false} />}
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <LegalLinks />
          {!user && <ThemeToggle />}
        </div>
      </div>
    </div>
  );
}
