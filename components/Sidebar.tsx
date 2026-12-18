"use client";

import { LogOut, MessageSquare, PanelLeftClose, SquarePen, Trash2 } from "lucide-react";
import type { ConversationSummary } from "@/lib/db/store";
import type { SessionUser } from "@/lib/session";
import { LegalLinks } from "./LegalPage";
import { Logo, initials } from "./Logo";
import { ThemeToggle } from "./theme";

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

export function Sidebar({
  open,
  onClose,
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
}: {
  open: boolean;
  onClose: () => void;
  onNewChat: () => void;
  user: SessionUser | null;
  /** null while the page is still asking the server. */
  historyEnabled: boolean | null;
  conversations: ConversationSummary[] | null;
  activeId: string | null;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onSignOut: () => void;
  /** A visitor without an account: no history, and a way to sign in. */
  guest?: boolean;
  onSignIn?: () => void;
}) {

  const closeOnMobile = () => {
    if (window.innerWidth < 768) onClose();
  };

  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-zinc-200/70 bg-zinc-50 transition-transform duration-200 dark:border-zinc-800 dark:bg-zinc-900 md:static md:z-auto ${
          open ? "translate-x-0" : "-translate-x-full md:hidden"
        }`}
      >
        <div className="flex h-12 items-center justify-between px-3">
          {/* Home: the landing page for guests; for signed-in people, the app with a new chat. A full page load, so the
              open chat is closed and the address matches what's shown. */}
          <a href="/" className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:opacity-80" aria-label="Schemata home">
            <Logo size={22} />
            <span className="text-sm font-semibold tracking-tight">Schemata</span>
          </a>
          <button onClick={onClose} className="icon-btn" title="Close sidebar" aria-label="Close sidebar">
            <PanelLeftClose size={18} />
          </button>
        </div>

        <div className="px-2">
          <button
            onClick={() => {
              onNewChat();
              closeOnMobile();
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-zinc-200/60 dark:hover:bg-zinc-800"
          >
            <SquarePen size={16} /> New chat
          </button>
        </div>

        <nav className="mt-4 flex-1 overflow-y-auto px-2" aria-label="Chat history">
          {guest && (
            <p className="mb-3 px-2 text-xs leading-5 text-zinc-500">
              Guest chats stay in this tab only and are gone when you close it. Sign in to keep them.
            </p>
          )}
          {guest && conversations?.length === 0 ? null : historyEnabled === false ? (
            <p className="px-2 text-xs text-zinc-500">History is off on this server. Set DATABASE_URL to save chats.</p>
          ) : historyEnabled === null || conversations === null ? (
            <div className="space-y-2 px-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-6 animate-pulse rounded bg-zinc-200/70 dark:bg-zinc-800" />
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <p className="px-2 text-xs text-zinc-500">No chats yet. Your designs will appear here.</p>
          ) : (
            groupByDate(conversations).map((g) => (
              <div key={g.name} className="mb-4">
                <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-zinc-500">{g.name}</p>
                {g.items.map((c) => (
                  <div
                    key={c.id}
                    className={`group flex items-center rounded-lg ${c.id === activeId ? "bg-zinc-200/80 dark:bg-zinc-800" : "hover:bg-zinc-200/60 dark:hover:bg-zinc-800"}`}
                  >
                    <button
                      onClick={() => {
                        onSelect(c.id);
                        closeOnMobile();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm text-zinc-700 dark:text-zinc-300"
                      title={c.title}
                    >
                      <MessageSquare size={14} className="shrink-0 text-zinc-400" />
                      <span className="truncate">{c.title}</span>
                      {c.versions > 1 && <span className="shrink-0 text-[10px] text-zinc-400">v{c.versions}</span>}
                    </button>
                    <button
                      onClick={() => onDelete(c.id)}
                      className="mr-1 hidden h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-400 hover:text-red-600 group-hover:flex"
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

        <div className="border-t border-zinc-200/70 px-3 py-2 dark:border-zinc-800">
          {guest && onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              className="mb-1 w-full rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Sign in or sign up
            </button>
          )}
          {user && (
            <div className="flex items-center gap-2 py-1">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-[11px] font-semibold tracking-wide text-white ring-2 ring-white/10">
                {initials(user.name || user.email)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{user.name || user.email.split("@")[0]}</span>
                <span className="block truncate text-[11px] text-zinc-500">{user.email}</span>
              </span>
              <button onClick={onSignOut} className="icon-btn" title="Sign out" aria-label="Sign out">
                <LogOut size={15} />
              </button>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-1">
            <LegalLinks className="px-1" />
            <ThemeToggle />
          </div>
        </div>
      </aside>
    </>
  );
}
