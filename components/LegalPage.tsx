import Link from "next/link";
import { LEGAL } from "@/lib/legal";
import { Logo } from "./Logo";
import { cn } from "@/lib/utils";

/** Shared layout for the Privacy Policy and Terms pages: readable width, plain typography, links back. */
export function LegalPage({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center gap-2.5 px-5 py-4">
          <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <Logo size={24} />
            {LEGAL.product}
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {LEGAL.updated}</p>
        <p className="mt-6 leading-7 text-secondary-foreground">{intro}</p>
        <div className="mt-8 space-y-9">{children}</div>
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-3xl flex-wrap gap-x-5 gap-y-2 px-5 py-6 text-sm text-muted-foreground">
          <Link href="/" className="hover:text-foreground">Home</Link>
          <Link href="/privacy" className="hover:text-foreground">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-foreground">Terms of Service</Link>
          <a href={`mailto:${LEGAL.contactEmail}`} className="hover:text-foreground">{LEGAL.contactEmail}</a>
        </div>
      </footer>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 leading-7 text-secondary-foreground">{children}</div>
    </section>
  );
}

export function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5">{children}</ul>;
}

export function ContactLink() {
  return (
    <a href={`mailto:${LEGAL.contactEmail}`} className="font-medium text-link underline underline-offset-2">
      {LEGAL.contactEmail}
    </a>
  );
}

/** Small "Privacy · Terms" links for the sign-in card and the sidebar. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      <Link href="/privacy" className="hover:text-foreground hover:underline">Privacy</Link>
      <span aria-hidden> · </span>
      <Link href="/terms" className="hover:text-foreground hover:underline">Terms</Link>
    </p>
  );
}
