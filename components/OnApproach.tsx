"use client";
import { useEffect, useRef, useState } from "react";

/** Keep the fragment target in the document before its controls are needed. */
export function OnApproach({
  children,
  fragment,
  reveal,
}: {
  children: React.ReactNode;
  fragment?: string;
  reveal?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, set] = useState(false);
  useEffect(() => {
    const open = () => set(true);
    const hash = () => {
      if (fragment && location.hash.split("=")[0] === fragment) open();
    };
    hash();
    if (!window.IntersectionObserver) {
      open();
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          open();
          observer.disconnect();
        }
      },
      { rootMargin: "320px" },
    );
    observer.observe(ref.current!);
    window.addEventListener("hashchange", hash);
    return () => {
      observer.disconnect();
      window.removeEventListener("hashchange", hash);
    };
  }, [fragment]);
  return (
    <div ref={ref} className="min-h-40">
      {(show || reveal) && children}
    </div>
  );
}
