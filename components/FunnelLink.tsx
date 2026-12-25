"use client";
import Link from "next/link";
import type { ComponentProps } from "react";
import { track } from "@/lib/analytics/client";
type Intent = "try_example" | "design_uml" | "sign_up" | "gallery";
export function FunnelLink({
  intent,
  ...props
}: ComponentProps<typeof Link> & { intent: Intent }) {
  return (
    <Link
      {...props}
      onClick={() => {
        if (intent !== "gallery") track("landing_cta_clicked", { cta: intent });
        if (intent === "gallery" || intent === "try_example")
          track("repo_submitted", {
            source: intent === "gallery" ? "gallery" : "home",
          });
      }}
    />
  );
}
