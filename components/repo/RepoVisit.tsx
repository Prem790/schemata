"use client";
import { useEffect, useRef } from "react";
import { track, visitorId } from "@/lib/analytics/client";

// A full direct navigation is the closest observable signal for a GitHub URL swap.
// SPA navigations already have a submission event. Reloads and history are not submissions.
export function RepoVisit({
  path,
  recordHit,
}: {
  path: string;
  recordHit?: (anonymous: string) => Promise<void>;
}) {
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (seen.current === path) return;
    seen.current = path;
    const nav = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (
      nav?.type === "navigate" &&
      !document.referrer &&
      new URL(nav.name).pathname === path
    )
      track("repo_submitted", { source: "url_swap" });
    const id = visitorId();
    if (id && recordHit) void recordHit(id).catch(() => {});
  }, [path, recordHit]);
  return null;
}
