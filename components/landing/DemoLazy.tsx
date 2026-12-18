"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

// The demo's code is downloaded only when its section comes near the screen, so it never slows the first load.
const LandingDemo = dynamic(() => import("./LandingDemo"), { ssr: false, loading: () => <DemoPlaceholder /> });

function DemoPlaceholder() {
  return <div className="aspect-[4/3] w-full rounded-2xl border border-border bg-card md:aspect-[2/1]" />;
}

export function DemoLazy() {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return <div ref={ref}>{near ? <LandingDemo /> : <DemoPlaceholder />}</div>;
}
