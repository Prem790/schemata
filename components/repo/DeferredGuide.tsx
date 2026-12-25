"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { OnApproach } from "@/components/OnApproach";
import type { GuideProps } from "./RepoGuide";

const Guide = dynamic(() => import("./RepoGuide").then((m) => m.RepoGuide), {
  ssr: false,
});

export function DeferredGuide(props: GuideProps) {
  const [request, open] = useState<{ label: string }>();
  useEffect(() => {
    const ask = (e: Event) =>
      open({ label: (e as CustomEvent<string>).detail });
    window.addEventListener("repo-ask", ask);
    return () => window.removeEventListener("repo-ask", ask);
  }, []);
  return (
    <OnApproach fragment="#ask" reveal={!!request}>
      <Guide {...props} requestPart={request} />
    </OnApproach>
  );
}
