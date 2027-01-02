"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState } from "react";

/** A page section that is always open on wide screens and folded on phones. Its content is in the HTML either way. */
export function PhoneFold({ title, opens, children }: { title: string; opens?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    if (opens && location.hash.startsWith(opens)) setOpen(true);
  }, [opens]);
  return (
    <section className="max-sm:rounded-2xl max-sm:border max-sm:bg-card max-sm:shadow-md">
      <h2 className="text-lg font-semibold tracking-tight sm:mb-4 sm:text-3xl">
        <span className="hidden sm:inline">{title}</span>
        <button type="button" className="flex min-h-14 w-full items-center gap-3 px-4 text-left sm:hidden" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <span className="flex-1">{title}</span>
          <ChevronDown className={`size-5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h2>
      <div id={id} className={open ? "max-sm:px-4 max-sm:pb-4" : "max-sm:hidden"}>
        {children}
      </div>
    </section>
  );
}
