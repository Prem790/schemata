import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = { title: "Chat", robots: { index: false } };

/** The app, signed in or not: visitors without an account use it in guest mode. */
export default function ChatPage() {
  return <AppShell />;
}
