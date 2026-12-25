"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
const Preview = dynamic(
  () => import("./StackPreview").then((m) => m.StackPreview),
  { ssr: false },
);
export function DeferredStack({ children }: { children: React.ReactNode }) {
  const [ready, set] = useState(false);
  useEffect(() => {
    let idle: number | undefined;
    const timer = setTimeout(() => {
      if (window.requestIdleCallback)
        idle = window.requestIdleCallback(() => set(true), { timeout: 2000 });
      else set(true);
    }, 750);
    return () => {
      clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, []);
  return <div className="stack-slot">{children}{ready && <Preview />}</div>;
}
