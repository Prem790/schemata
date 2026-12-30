import { headers } from "next/headers";
import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";

// Only the public, empty designer is a search destination. Never index a
// conversation link or a visitor's personalised workspace.
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const h = await headers();
  const index =
    !h.has("cookie") &&
    !h.has("authorization") &&
    !Object.keys(await searchParams).length;
  return {
    title: "Designer",
    robots: { index },
    alternates: { canonical: "/chat" },
  };
}

/** The app, signed in or not: visitors without an account use it in guest mode. */
export default async function ChatPage({ searchParams }: { searchParams: Promise<{ c?: string | string[] }> }) {
  const { c } = await searchParams;
  return <AppShell openId={typeof c === "string" ? c : null} />;
}
