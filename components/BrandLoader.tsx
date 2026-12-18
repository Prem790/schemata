"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { LogoMark } from "./Logo";

/**
 * The one loading screen used across the app: the Schemata mark drawing itself in a loop, with a short line saying
 * what is happening. For people who ask for reduced motion the mark simply stays still.
 * - screen: fills the window (opening the app)
 * - inline: fills its parent (opening a chat inside the app)
 * - overlay: covers everything, even an open dialog (signing in, leaving a page)
 */
export function BrandLoader({ label, variant = "screen" }: { label: string; variant?: "screen" | "inline" | "overlay" }) {
  const body = (
    <div
      role="status"
      aria-live="polite"
      className={
        variant === "inline"
          ? "flex h-full min-h-48 flex-col items-center justify-center gap-4"
          : variant === "overlay"
            ? "fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 bg-background"
            : "flex h-dvh flex-col items-center justify-center gap-4 bg-background"
      }
    >
      <LogoMark size={variant === "inline" ? 44 : 56} className="logo-loop" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
  return variant === "overlay" ? <Overlay>{body}</Overlay> : body;
}

/** Renders into <body>, so a parent with a transform (an open dialog) can't trap the full-screen cover. */
function Overlay({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? createPortal(children, document.body) : null;
}
