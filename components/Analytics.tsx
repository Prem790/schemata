"use client";

import { useEffect } from "react";
import { startAnalytics } from "@/lib/analytics/client";

/** Starts product analytics after the page loads (does nothing without a PostHog key). */
export function Analytics() {
  useEffect(() => startAnalytics(), []);
  return null;
}
