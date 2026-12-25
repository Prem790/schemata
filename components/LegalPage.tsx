import Link from "next/link";
import { LEGAL } from "@/lib/legal";
import { Logo } from "./Logo";
import { cn } from "@/lib/utils";

/** Shared layout for the Privacy Policy and Terms pages: readable width, plain typography, links back. */
export function LegalPage({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200/70 dark:border-zinc-800">
        <div className="mx-auto flex max-w-3xl items-center gap-2.5 px-5 py-4">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <Logo size={24} />
            {LEGAL.product}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-zinc-500">Last updated: {LEGAL.updated}</p>
        <p className="mt-6 leading-7 text-zinc-700 dark:text-zinc-300">{intro}</p>
        <div className="mt-8 space-y-9">{children}</div>
      </main>
      <footer className="border-t border-zinc-200/70 dark:border-zinc-800">
        <div className="mx-auto flex max-w-3xl flex-wrap gap-x-5 gap-y-2 px-5 py-6 text-sm text-zinc-500">
          <Link href="/" className="hover:text-zinc-900 dark:hover:text-zinc-100">Home</Link>
          <Link href="/privacy" className="hover:text-zinc-900 dark:hover:text-zinc-100">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-zinc-900 dark:hover:text-zinc-100">Terms of Service</Link>
          <a href={`mailto:${LEGAL.contactEmail}`} className="hover:text-zinc-900 dark:hover:text-zinc-100">{LEGAL.contactEmail}</a>
        </div>
      </footer>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 leading-7 text-zinc-700 dark:text-zinc-300">{children}</div>
    </section>
  );
}

export function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5">{children}</ul>;
}

export function ContactLink() {
  return (
    <a href={`mailto:${LEGAL.contactEmail}`} className="font-medium text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400">
      {LEGAL.contactEmail}
    </a>
  );
}

/** Small "Privacy · Terms" links for the sign-in card and the sidebar. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={cn("text-[11px] text-muted-foreground", className)}>
      <Link href="/privacy" className="hover:text-zinc-900 hover:underline dark:hover:text-zinc-100">Privacy</Link>
      <span aria-hidden> · </span>
      <Link href="/terms" className="hover:text-zinc-900 hover:underline dark:hover:text-zinc-100">Terms</Link>
    </p>
  );
}
