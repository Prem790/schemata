"use client";

import { MessageSquare, PanelLeftClose, SquarePen } from "lucide-react";
import { EXAMPLES } from "@/lib/examples";
import { normalizeDiagramTypes, type DiagramType } from "@/lib/uml/types";
import type { Health } from "./ChatApp";

// Placeholder history until conversations are stored in the database.
const HISTORY = [
  { group: "Today", items: [EXAMPLES[0], EXAMPLES[1]] },
  { group: "Previous", items: [EXAMPLES[2]] },
];

export function Sidebar({
  open,
  onClose,
  onNewChat,
  onPick,
  health,
}: {
  open: boolean;
  onClose: () => void;
  onNewChat: () => void;
  onPick: (prompt: string, types: DiagramType[]) => void;
  health: Health | null;
}) {
  const status = !health
    ? { cls: "bg-zinc-400", text: "Checking…" }
    : health.ok
      ? { cls: "bg-emerald-500", text: "Ready" }
      : { cls: "bg-amber-500", text: !health.plantuml ? "PlantUML offline" : "LLM key missing" };

  const pick = (prompt: string, types: string[]) => {
    const n = normalizeDiagramTypes(types);
    onPick(prompt, n.ok ? n.types : []);
    if (window.innerWidth < 768) onClose();
  };

  return (
    <>
      {/* Dim the page behind the sidebar on small screens. */}
      {open && <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-zinc-200/70 bg-zinc-50 transition-transform duration-200 dark:border-zinc-800 dark:bg-zinc-900 md:static md:z-auto ${
          open ? "translate-x-0" : "-translate-x-full md:hidden"
        }`}
      >
        <div className="flex h-12 items-center justify-between px-3">
          <span className="text-sm font-semibold tracking-tight">UML Chat</span>
          <button onClick={onClose} className="icon-btn" title="Close sidebar" aria-label="Close sidebar">
            <PanelLeftClose size={18} />
          </button>
        </div>

        <div className="px-2">
          <button onClick={onNewChat} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-zinc-200/60 dark:hover:bg-zinc-800">
            <SquarePen size={16} /> New chat
          </button>
        </div>

        <nav className="mt-4 flex-1 overflow-y-auto px-2">
          {HISTORY.map((g) => (
            <div key={g.group} className="mb-4">
              <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wide text-zinc-500">{g.group}</p>
              {g.items.map((item) => (
                <button
                  key={item.title}
                  onClick={() => pick(item.prompt, item.types)}
                  className="flex w-full items-center gap-2 truncate rounded-lg px-2 py-1.5 text-left text-sm text-zinc-700 hover:bg-zinc-200/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  title={item.title}
                >
                  <MessageSquare size={14} className="shrink-0 text-zinc-400" />
                  <span className="truncate">{item.title}</span>
                </button>
              ))}
            </div>
          ))}
          <p className="px-2 text-[11px] text-zinc-400">Sample history. Saved chats arrive with the database step.</p>
        </nav>

        <div className="flex items-center gap-2 border-t border-zinc-200/70 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800">
          <span className={`h-2 w-2 rounded-full ${status.cls}`} />
          <span>{status.text}</span>
          {health?.model && <span className="ml-auto truncate font-mono text-[11px]">{health.model}</span>}
        </div>
      </aside>
    </>
  );
}
