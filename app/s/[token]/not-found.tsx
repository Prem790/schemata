import Link from "next/link";
import { Logo } from "@/components/Logo";

/** Shown for a link that was turned off, belongs to a deleted chat, or never existed (all look the same). */
export default function SharedLinkNotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <Logo size={32} />
      <h1 className="text-lg font-semibold tracking-tight">This link isn&apos;t available</h1>
      <p className="max-w-sm text-sm text-muted-foreground">The owner may have turned it off, or the link is incomplete. Ask them for a new one.</p>
      <Link href="/" className="mt-2 text-sm font-medium underline-offset-2 hover:underline">
        Go to Schemata
      </Link>
    </main>
  );
}
