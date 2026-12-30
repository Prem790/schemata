"use client";

import { GitBranch, PanelLeftClose, Search, SquarePen, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { groupByDate } from "@/lib/dateGroups";
import type { ConversationSummary } from "@/lib/db/store";
import type { MyRepo } from "@/lib/db/repos";
import { repoPagePath } from "@/lib/repo/names";
import type { SessionUser } from "@/lib/session";
import { AccountMenu } from "./AccountMenu";
import { LegalLinks } from "./LegalPage";
import { Logo } from "./Logo";
import { SiteFeedback } from "./SiteFeedback";
import { ThemeToggle } from "./theme";
import { Button } from "./ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";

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

/** The signed-in person's repositories: null while loading, "failed" if they couldn't be read. */
function useMyRepos(user: SessionUser | null): MyRepo[] | null | "failed" {
  const [repos, setRepos] = useState<MyRepo[] | null | "failed">(null);
  const id = user?.id;
  useEffect(() => {
    if (!id) return;
    const ctrl = new AbortController();
    fetch("/api/repos/mine", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((b) => setRepos(b.repos))
      .catch(() => !ctrl.signal.aborted && setRepos("failed"));
    return () => ctrl.abort();
  }, [id]);
  return repos;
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

/** Designs, repositories and the profile. A column on wide screens; a drawer from the left on phones and small tablets. */
export function Sidebar(props: Props) {
  const { open, drawerOpen, onDrawerChange } = props;
  const repos = useMyRepos(props.user);
  return (
    <>
      {open && (
        <aside aria-label="Designs and repositories" className="my-3 ml-3 hidden w-[272px] shrink-0 flex-col overflow-hidden rounded-3xl border bg-card shadow-md md:flex">
          <SidebarBody {...props} repos={repos} inDrawer={false} />
        </aside>
      )}
      <Sheet open={drawerOpen} onOpenChange={onDrawerChange}>
        <SheetContent side="left" showCloseButton={false} className="w-[86vw] max-w-xs gap-0 bg-card p-0 pb-[env(safe-area-inset-bottom)] md:hidden">
          <SheetTitle className="sr-only">Designs and repositories</SheetTitle>
          <SheetDescription className="sr-only">Your designs, your repositories, search and account.</SheetDescription>
          <SidebarBody {...props} repos={repos} inDrawer />
        </SheetContent>
      </Sheet>
    </>
  );
}

const row = "flex min-h-11 items-center rounded-lg px-3 text-sm transition-colors hover:bg-accent md:min-h-9";
const heading = "px-3 pb-1 pt-4 text-base font-semibold";

function ListSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-3 px-3 py-2">
      <p role="status" className="sr-only">
        {label}
      </p>
      {[90, 72, 80].map((w) => (
        <div key={w} className="skeleton-late" aria-hidden>
          <div className="h-4 rounded-sm bg-skeleton" style={{ width: `${w}%` }} />
        </div>
      ))}
    </div>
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
  repos,
  inDrawer,
}: Props & { repos: ReturnType<typeof useMyRepos>; inDrawer: boolean }) {
  const [query, setQuery] = useState("");
  const { searching, items } = useSearch(query, conversations, !guest && !!user, conversations);
  const close = () => (inDrawer ? onDrawerChange(false) : onClose());
  const afterPick = () => inDrawer && onDrawerChange(false);
  const canSearch = !!historyEnabled && (conversations?.length ?? 0) > 0;
  const hint = "px-3 py-1 text-sm text-muted-foreground";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between pl-4 pr-2.5">
        {/* The home page. A full page load, so the open chat is closed. */}
        <a href="/" className="flex min-h-11 items-center gap-2 rounded-md hover:opacity-80" aria-label="Schemata home">
          <Logo size={28} />
          <span className="font-display text-lg font-semibold tracking-tight">Schemata</span>
        </a>
        <button type="button" onClick={close} className="icon-btn" title={inDrawer ? "Close" : "Close sidebar"} aria-label={inDrawer ? "Close" : "Close sidebar"}>
          {inDrawer ? <X size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>

      <div className="shrink-0 px-2.5">
        <Button
          variant="secondary"
          className="h-11 w-full font-semibold"
          title="New design (Ctrl K)"
          onClick={() => {
            onNewChat();
            afterPick();
          }}
        >
          <SquarePen className="size-4" aria-hidden /> New design
        </Button>
        <nav aria-label="Site" className="mt-2">
          <a href="/" className={row}>
            Home
          </a>
          <Link href="/repos" className={row}>
            Gallery
          </Link>
        </nav>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
        <section aria-labelledby={`designs-${inDrawer}`}>
          <h2 id={`designs-${inDrawer}`} className={heading}>
            Designs
          </h2>
          {canSearch && (
            <label className="mb-1 mt-1 flex items-center gap-2 rounded-lg border border-input px-3 focus-within:border-ring">
              <Search size={14} className="shrink-0 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && query && (e.stopPropagation(), setQuery(""))}
                placeholder="Search designs"
                aria-label="Search designs"
                maxLength={100}
                className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:h-9 md:text-sm [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <button type="button" onClick={() => setQuery("")} className="-mr-2 grid size-8 place-items-center text-muted-foreground hover:text-foreground" aria-label="Clear search">
                  <X size={14} />
                </button>
              )}
            </label>
          )}
          {guest && <p className={hint}>Kept in this tab only, and gone when you close it. Sign in to keep them.</p>}
          {guest && conversations?.length === 0 ? null : historyEnabled === false ? (
            <p className={hint}>Saving is off on this server. Set DATABASE_URL to keep designs.</p>
          ) : historyEnabled === null || items === null ? (
            <ListSkeleton label="Loading your designs" />
          ) : items.length === 0 ? (
            <p className={hint}>{searching ? `Nothing matches “${query.trim()}”.` : "Designs you make are kept here."}</p>
          ) : (
            groupByDate(items).map((g) => (
              <div key={g.name}>
                <h3 className="px-3 pb-1 pt-2.5 font-sans text-xs text-muted-foreground">{g.name}</h3>
                <ul>
                  {g.items.map((c) => {
                    const on = c.id === activeId;
                    return (
                      <li
                        key={c.id}
                        className={`group relative flex items-center rounded-lg border transition-colors ${on ? "border-foreground/10 bg-signal text-signal-ink dark:border-signal/40 dark:bg-signal/15" : "border-transparent hover:bg-accent"}`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelect(c.id);
                            afterPick();
                          }}
                          className={`flex min-h-11 min-w-0 flex-1 items-center rounded-lg px-3 text-left text-sm md:min-h-9 ${on ? "font-semibold" : ""}`}
                          title={c.title}
                          aria-current={on ? "page" : undefined}
                        >
                          <span className="truncate">{c.title}</span>
                        </button>
                        {/* Shown on hover, on keyboard focus, and always on touch screens. */}
                        <button
                          type="button"
                          onClick={() => onDelete(c)}
                          className="grid h-8 w-0 shrink-0 place-items-center overflow-hidden rounded-md hover:text-destructive focus-visible:w-8 group-focus-within:w-8 group-hover:w-8 max-md:size-11 [@media(hover:none)]:w-11"
                          title="Delete design"
                          aria-label={`Delete ${c.title}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </section>

        {user && (
          <section aria-labelledby={`repos-${inDrawer}`}>
            <h2 id={`repos-${inDrawer}`} className={heading}>
              Repos
            </h2>
            {repos === null ? (
              <ListSkeleton label="Loading your repositories" />
            ) : repos === "failed" ? (
              <p className={hint}>Couldn&apos;t load your repositories. Reload the page to try again.</p>
            ) : repos.length === 0 ? (
              <p className={hint}>Repositories you map or ask about are kept here.</p>
            ) : (
              <ul>
                {repos.map((r) => (
                  <li key={`${r.owner}/${r.name}`}>
                    <Link href={repoPagePath(r.owner, r.name)} className={`${row} gap-2.5`} title={`${r.owner}/${r.name}`}>
                      <GitBranch className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="truncate">
                        {r.owner}/{r.name}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      <div className="shrink-0 border-t border-border p-2.5">
        {guest && onSignIn && (
          <Button variant="secondary" className="mb-2 h-11 w-full font-semibold" onClick={onSignIn}>
            Sign in or sign up
          </Button>
        )}
        {user && <AccountMenu user={user} variant="sidebar" onSignOut={onSignOut} showChatsLink={false} usageKey={conversations} />}
        <div className="flex min-h-8 items-center justify-between gap-2 px-1 pt-1.5">
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <LegalLinks className="whitespace-nowrap" />
            {!user && (
              <>
                <span aria-hidden>·</span>
                <SiteFeedback className="hover:text-foreground hover:underline" />
              </>
            )}
          </span>
          {!user && <ThemeToggle />}
        </div>
      </div>
    </div>
  );
}
