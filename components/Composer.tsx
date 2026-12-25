"use client";

import { ArrowUp, Check, LayoutGrid, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DIAGRAM_GROUPS, DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";

const MIN_PROMPT = 10;

export function Composer({
  prompt,
  setPrompt,
  types,
  setTypes,
  max,
  running,
  onSend,
  onStop,
  placeholder = "Describe the system you want to design…",
}: {
  prompt: string;
  setPrompt: (p: string) => void;
  types: DiagramType[];
  setTypes: (t: DiagramType[]) => void;
  max: number;
  running: boolean;
  onSend: () => void;
  onStop: () => void;
  placeholder?: string;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Grow the text box with its content, up to a limit.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [prompt]);

  // Close the picker on outside click or Escape.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPickerOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  const toggle = (t: DiagramType) =>
    setTypes(types.includes(t) ? types.filter((x) => x !== t) : types.length < max ? [...types, t] : types);

  const tooShort = prompt.trim().length < MIN_PROMPT;
  const canSend = !running && !tooShort && types.length > 0;
  const hint = types.length === 0 ? "Pick at least one diagram." : prompt.trim() && tooShort ? "Describe the system in a little more detail." : null;

  return (
    <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4 sm:pb-4">
      <form
        className="mx-auto w-full max-w-4xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) onSend();
        }}
      >
        <div className="rounded-2xl border border-zinc-200 bg-white shadow-sm focus-within:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:focus-within:border-zinc-700">
          <textarea
            ref={textRef}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (canSend) onSend();
              }
            }}
            id="prompt"
            rows={1}
            placeholder={placeholder}
            className="block w-full resize-none bg-transparent px-4 pt-3.5 text-base leading-relaxed sm:text-sm outline-none placeholder:text-zinc-400"
            aria-label="System description"
          />

          {types.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-2">
              {types.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-md bg-zinc-100 py-0.5 pl-2 pr-1 text-xs text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {DIAGRAM_LABELS[t]}
                  <button type="button" onClick={() => toggle(t)} className="rounded p-0.5 hover:bg-zinc-200 dark:hover:bg-zinc-700" aria-label={`Remove ${DIAGRAM_LABELS[t]}`}>
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between px-2 pb-2 pt-2">
            <div ref={pickerRef} className="relative">
              <button
                type="button"
                onClick={() => setPickerOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                aria-expanded={pickerOpen}
              >
                <LayoutGrid size={15} /> Diagrams
                <span className="text-zinc-500 dark:text-zinc-400">
                  {types.length}/{max}
                </span>
              </button>

              {pickerOpen && (
                <div className="absolute bottom-full left-0 z-20 mb-2 max-h-[60vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
                  {DIAGRAM_GROUPS.map((g) => (
                    <div key={g.name} className="mb-1">
                      <p className="px-2 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">{g.name}</p>
                      {g.types.map(({ type, hint }) => {
                        const on = types.includes(type);
                        const disabled = !on && types.length >= max;
                        return (
                          <button
                            type="button"
                            key={type}
                            onClick={() => toggle(type)}
                            disabled={disabled}
                            className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-zinc-800"
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                on ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900" : "border-zinc-300 dark:border-zinc-600"
                              }`}
                            >
                              {on && <Check size={11} strokeWidth={3} />}
                            </span>
                            <span>
                              <span className="block text-sm">{DIAGRAM_LABELS[type]}</span>
                              <span className="block text-xs text-zinc-500">{hint}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                  <p className="px-2 pb-1 pt-2 text-[11px] text-zinc-500 dark:text-zinc-400">Up to {max} diagrams per message.</p>
                </div>
              )}
            </div>

            {running ? (
              <button type="button" onClick={onStop} className="send-btn" title="Stop generating" aria-label="Stop generating">
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button type="submit" disabled={!canSend} className="send-btn" title="Generate (Enter)" aria-label="Generate">
                <ArrowUp size={16} strokeWidth={2.5} />
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 h-4 text-center text-[11px] text-zinc-500 dark:text-zinc-400">{hint ?? "Enter to send · Shift + Enter for a new line"}</p>
      </form>
    </div>
  );
}
