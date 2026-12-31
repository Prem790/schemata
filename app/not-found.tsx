import type { Metadata } from "next";
import Link from "next/link";
import { StatusPage } from "@/components/StatusPage";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <StatusPage
      title="There's no page at this address"
      text={
        <>
          The link may be old, or have a typing mistake. To open a repository&apos;s map, put its owner and name after the site:{" "}
          <span className="font-mono text-[0.85em]">schemata.co.in/owner/repo</span>
        </>
      }
    >
      <Button asChild className="h-11 px-5">
        <Link href="/">Go to the homepage</Link>
      </Button>
      <Button asChild variant="secondary" className="h-11 px-5">
        <Link href="/repos">See the gallery</Link>
      </Button>
    </StatusPage>
  );
}
