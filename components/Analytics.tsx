"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { startAnalytics, track } from "@/lib/analytics/client";

/** Starts product analytics after the page loads (does nothing without a PostHog key). */
export function Analytics() {
  const pathname = usePathname();
  const previous = useRef<string | null>(null);
  useEffect(() => {
    startAnalytics();
    if (!pathname || previous.current === pathname) return;
    previous.current = pathname;
    track("$pageview", { $current_url: location.origin + pathname, $pathname: pathname });
  }, [pathname]);
  return null;
}
