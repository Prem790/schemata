"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FunnelLink } from "./FunnelLink";
import { ThemeToggle } from "./theme";

function Links({ className, onPick }: { className: string; onPick?: () => void }) {
  const path = usePathname();
  const current = (to: string) => (path === to ? ("page" as const) : undefined);
  const cls = `${className} rounded-md font-medium transition-colors hover:bg-accent aria-[current=page]:font-semibold`;
  return (
    <div className="contents" onClick={onPick}>
      <Link href="/repos" className={cls} aria-current={current("/repos")}>
        Gallery
      </Link>
      <FunnelLink intent="design_uml" href="/chat" className={cls} aria-current={current("/chat")}>
        Designer
      </FunnelLink>
      <Link href="/#build-kit" className={cls}>
        Build Kit
      </Link>
    </div>
  );
}

/** The links, beside the logo from 768 px wide. */
export function HeaderLinks() {
  return (
    <nav aria-label="Primary" className="hidden items-center gap-1 text-sm md:flex">
      <Links className="inline-flex h-9 items-center px-3" />
    </nav>
  );
}

/** The same links in a menu, on phones only. */
export function HeaderMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div
      ref={ref}
      className="relative md:hidden"
      onBlur={(e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node) && setOpen(false)}
    >
      <button
        ref={button}
        type="button"
        className="grid size-11 place-items-center rounded-lg hover:bg-accent"
        aria-label={open ? "Close menu" : "Menu"}
        aria-expanded={open}
        aria-controls="site-menu"
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
      </button>
      {open && (
        <nav id="site-menu" aria-label="Menu" className="absolute left-0 top-full z-20 mt-1 grid w-60 gap-0.5 rounded-xl border bg-popover p-2 shadow-lg">
          <Links className="flex min-h-11 items-center px-3" onPick={() => setOpen(false)} />
          <div className="mt-1 flex min-h-11 items-center justify-between border-t px-3 pt-1 text-sm text-muted-foreground">
            Theme <ThemeToggle />
          </div>
        </nav>
      )}
    </div>
  );
}
