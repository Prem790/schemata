"use client";

import { Check, GitBranch, Workflow, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { track } from "@/lib/analytics/client";
import { type InputMode, isRepoLink, limitText } from "@/lib/inputMode";
import { parseRepoInput, repoPagePath } from "@/lib/repo/names";
import { DIAGRAM_GROUPS, DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

const MIN_PROMPT = 10;

const MODES: { mode: InputMode; label: string; short: string; Icon: typeof Workflow }[] = [
  { mode: "map", label: "Map a repo", short: "Map", Icon: GitBranch },
  { mode: "design", label: "Design a system", short: "Design", Icon: Workflow },
];

/**
 * The shared input bar. "Map a repo" takes one GitHub address and opens that repository's page; "Design a system" takes
 * a description and the diagrams to draw, and hands both to `onSend`. Pasting a GitHub address on its own switches to
 * the first. Leave `setMode` out for a bar that only designs.
 */
export function Composer({
  mode = "design",
  setMode,
  prompt,
  setPrompt,
  types,
  setTypes,
  max,
  running = false,
  onSend,
  onStop,
  placeholder = "Describe a system",
  sendLabel = "Send",
  surface = "chat",
  lit = false,
  className,
}: {
  mode?: InputMode;
  setMode?: (m: InputMode) => void;
  prompt: string;
  setPrompt: (p: string) => void;
  types: DiagramType[];
  setTypes: (t: DiagramType[]) => void;
  /** Diagrams allowed in one message; null until we know who is asking. */
  max: number | null;
  running?: boolean;
  onSend: () => void;
  onStop?: () => void;
  placeholder?: string;
  sendLabel?: string;
  /** Where the bar is, for the usage counts. */
  surface?: "chat" | "home";
  /** The homepage's light that travels round the edge. It stops while the bar is in use. */
  lit?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const [repo, setRepo] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const repoRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const mapping = mode === "map" && !!setMode;
  // The smaller limit holds until the session says otherwise; no number is shown for it.
  const limit = max ?? 4;

  // Grow the text box with its content, up to a limit.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
    };
    // Its width follows the window, the sidebar and the bar's own layout; only a new width changes the wrapping.
    let width = -1;
    const watch = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      fit();
    });
    fit();
    watch.observe(el);
    return () => watch.disconnect();
  }, [prompt, mapping]);

  // Close the picker on an outside click or Escape.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPickerOpen(false);
      pickerButton.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  const switchTo = (next: InputMode) => {
    setProblem(null);
    setPickerOpen(false);
    setMode?.(next);
    setTimeout(() => (next === "map" ? repoRef : textRef).current?.focus());
  };

  const toggle = (t: DiagramType) => {
    setProblem(null);
    setTypes(types.includes(t) ? types.filter((x) => x !== t) : types.length < limit ? [...types, t] : types);
  };

  const submit = () => {
    if (mapping) {
      const r = parseRepoInput(repo);
      if (!r) {
        setProblem(repo.trim() ? "That isn't a GitHub repository. Use a link or a name like owner/repo." : "Paste a GitHub link, or type owner/repo.");
        return repoRef.current?.focus();
      }
      if (surface === "home") track("landing_cta_clicked", { cta: "map_repo" });
      track("repo_submitted", { source: surface });
      return router.push(repoPagePath(r.owner, r.name));
    }
    if (running) return;
    if (prompt.trim().length < MIN_PROMPT) {
      setProblem(prompt.trim() ? "Add a little more detail, so there is something to draw." : "Describe the system first.");
      return textRef.current?.focus();
    }
    if (!types.length) {
      setProblem("Choose at least one diagram, then send. Your text is kept.");
      setPickerOpen(true);
      setTimeout(() => pickerRef.current?.querySelector<HTMLElement>("[role=checkbox]")?.focus());
      return;
    }
    setProblem(null);
    setPickerOpen(false);
    onSend();
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData("text");
    // Only when the address would be everything in the box.
    const el = e.currentTarget;
    const rest = el.value.slice(0, el.selectionStart) + el.value.slice(el.selectionEnd);
    if (!setMode || rest.trim() || !isRepoLink(text)) return;
    e.preventDefault();
    setRepo(text.trim());
    switchTo("map");
  };

  return (
    <form
      className={cn("w-full", className)}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {/* The layout follows the bar's own width, not the window's: beside the open sidebar it can be narrow on a wide
          screen. Under 720 px the text has a row to itself and the controls sit below it;
          just above that the buttons use shorter words, so the text keeps a readable width. */}
      <div className="@container">
        <div className="relative">
          {lit && <span className="input-light" aria-hidden />}
        <div
          className={cn(
            "relative flex flex-wrap items-end gap-1.5 rounded-2xl border bg-card p-1.5 text-left shadow-lg transition-colors",
            problem ? "border-destructive" : "border-border focus-within:border-ring",
          )}
        >
          {setMode && (
            <div role="group" aria-label="What to make" className="flex gap-1 rounded-xl bg-muted p-1 @max-[320px]:w-full">
              {MODES.map(({ mode: m, label, short, Icon }) => (
                <button
                  key={m}
                  type="button"
                  aria-label={label}
                  aria-pressed={mode === m}
                  onClick={() => switchTo(m)}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 text-sm @max-[520px]:px-2.5 font-semibold transition-colors hover:bg-accent aria-pressed:bg-card aria-pressed:shadow-sm md:min-h-10 dark:aria-pressed:bg-secondary"
                >
                  <Icon className="size-4 @max-[520px]:hidden" aria-hidden />
                  <span className="@max-[520px]:hidden @min-[720px]:@max-[880px]:hidden">{label}</span>
                  <span className="@min-[520px]:@max-[720px]:hidden @min-[880px]:hidden">{short}</span>
                </button>
              ))}
            </div>
          )}

          {mapping ? (
            <input
              ref={repoRef}
              value={repo}
              onChange={(e) => {
                setRepo(e.target.value);
                setProblem(null);
              }}
              placeholder="GitHub link or owner/repo"
              aria-label="GitHub repository"
              aria-invalid={!!problem}
              aria-describedby={hintId}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              className="h-12 min-w-0 flex-1 bg-transparent px-3 text-base outline-none placeholder:text-muted-foreground @max-[720px]:order-first @max-[720px]:basis-full"
            />
          ) : (
            <textarea
              ref={textRef}
              id="prompt"
              rows={1}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value);
                setProblem(null);
              }}
              onPaste={onPaste}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder={placeholder}
              aria-label="System description"
              aria-invalid={!!problem}
              aria-describedby={hintId}
              className="block min-w-0 flex-1 resize-none bg-transparent px-3 py-3 text-base outline-none placeholder:text-muted-foreground @max-[720px]:order-first @max-[720px]:basis-full"
            />
          )}

          {!mapping && (
            <div ref={pickerRef} className="@min-[520px]:relative">
              <Button
                ref={pickerButton}
                type="button"
                variant="outline"
                onClick={() => setPickerOpen((o) => !o)}
                className="h-12 px-3 font-semibold @min-[520px]:px-4"
                aria-expanded={pickerOpen}
                aria-haspopup="dialog"
              >
                {types.length ? (
                  `${types.length} diagram${types.length > 1 ? "s" : ""}`
                ) : (
                  <>
                    <span className="@max-[520px]:hidden @min-[720px]:@max-[880px]:hidden">Choose diagrams</span>
                    <span className="@min-[520px]:@max-[720px]:hidden @min-[880px]:hidden">Diagrams</span>
                  </>
                )}
              </Button>
              {pickerOpen && <Picker types={types} toggle={toggle} max={max} limit={limit} problem={types.length ? null : problem} />}
            </div>
          )}

          {running && !mapping ? (
            <Button type="button" variant="secondary" onClick={onStop} className="ml-auto h-12 min-w-18 px-4 font-bold @min-[520px]:px-5">
              Stop
            </Button>
          ) : (
            <Button type="submit" className="ml-auto h-12 min-w-18 px-4 font-bold @min-[520px]:px-5">
              {mapping ? "Map it" : sendLabel}
            </Button>
          )}

          {!mapping && types.length > 0 && (
            <ul className="flex basis-full flex-wrap gap-1.5 px-1.5 pb-1 @max-[520px]:hidden" aria-label="Diagrams to draw">
              {types.map((t) => (
                <li key={t}>
                  <button
                    type="button"
                    onClick={() => toggle(t)}
                    aria-label={`Remove ${DIAGRAM_LABELS[t]}`}
                    className="inline-flex min-h-7 items-center gap-1.5 rounded-sm bg-secondary px-2 text-xs text-foreground transition-colors hover:bg-accent"
                  >
                    {DIAGRAM_LABELS[t]} <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        </div>
        <div id={hintId} role={problem ? "alert" : undefined} className={cn("mt-2 min-h-[18px] text-xs", surface === "home" ? "px-1" : "text-center", problem ? "text-destructive" : "text-muted-foreground @max-[520px]:hidden")}>
          {problem ?? (mapping ? "Opens the repository's map. Nothing is analysed until you ask for it." : "Enter to send, Shift + Enter for a new line")}
        </div>
      </div>
    </form>
  );
}

function Picker({ types, toggle, max, limit, problem }: { types: DiagramType[]; toggle: (t: DiagramType) => void; max: number | null; limit: number; problem: string | null }) {
  return (
    <div
      role="dialog"
      aria-label="Diagrams to draw"
      className="absolute bottom-full right-0 z-20 mb-3 max-h-[min(60dvh,34rem)] w-[23rem] overflow-y-auto overscroll-contain rounded-xl border bg-popover p-2 shadow-lg @max-[520px]:left-0 @max-[520px]:w-auto"
    >
      <p className={cn("px-2 pb-1 pt-1.5 text-sm font-semibold", problem && "text-destructive")}>{problem ? "Choose at least one diagram" : limitText(max)}</p>
      {problem && max !== null && <p className="px-2 pb-1 text-xs text-muted-foreground">{limitText(max)}.</p>}
      {DIAGRAM_GROUPS.map((g) => (
        <div key={g.name} role="group" aria-label={g.name} className="mb-1">
          <p className="px-2 pb-1 pt-2 text-xs text-muted-foreground">{g.name}</p>
          {g.types.map(({ type, hint }) => {
            const on = types.includes(type);
            return (
              <button
                key={type}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(type)}
                disabled={!on && types.length >= limit}
                className="flex min-h-11 w-full items-start gap-2.5 rounded-sm px-2 py-1.5 text-left transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
              >
                <span className={cn("mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-[5px] border", on ? "border-primary bg-primary text-primary-foreground" : "border-input")}>
                  {on && <Check size={12} strokeWidth={3} aria-hidden />}
                </span>
                <span>
                  <span className="block text-sm font-medium">{DIAGRAM_LABELS[type]}</span>
                  <span className="block text-xs text-muted-foreground">{hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
