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
    title: "Chat",
    robots: { index },
    alternates: { canonical: "/chat" },
  };
}

/** The app, signed in or not: visitors without an account use it in guest mode. */
export default function ChatPage() {
  return <AppShell />;
}
