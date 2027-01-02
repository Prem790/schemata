import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { Children, isValidElement } from "react";
import { slug } from "@/lib/export/slug";
import { LEGAL } from "@/lib/legal";
import { cn } from "@/lib/utils";
import { PageShell, PageTitle } from "./PageShell";

/** Shared layout for the Privacy Policy and Terms pages: a list of contents, then one readable column. `children`: Sections. */
export function LegalPage({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  const titles = Children.toArray(children).flatMap((c) => (isValidElement<{ title?: string }>(c) && c.props.title ? [c.props.title] : []));
  const contents = (
    <ul>
      {titles.map((t) => (
        <li key={t}>
          <a href={`#${slug(t)}`} className="inline-flex min-h-8 items-center py-1 text-secondary-foreground transition-colors hover:text-link hover:underline max-lg:min-h-11">
            {t}
          </a>
        </li>
      ))}
    </ul>
  );
  return (
    <PageShell className="grid max-w-6xl gap-x-16 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <header className="lg:col-start-2">
        <PageTitle>{title}</PageTitle>
        <p className="mt-3 text-sm text-muted-foreground">Last updated: {LEGAL.updated}</p>
        <p className="mt-6 max-w-[70ch] leading-7">{intro}</p>
      </header>
      <details className="mt-6 rounded-2xl border bg-card px-4 lg:hidden">
        <summary className="flex min-h-12 items-center justify-between font-semibold">
          On this page <ChevronDown className="size-4" aria-hidden />
        </summary>
        <nav aria-label="On this page" className="pb-3">
          {contents}
        </nav>
      </details>
      <nav aria-labelledby="contents" className="self-start text-sm max-lg:hidden lg:sticky lg:top-8 lg:row-start-2 lg:mt-12">
        <p id="contents" className="mb-1 font-semibold">
          On this page
        </p>
        {contents}
      </nav>
      <div className="mt-10 space-y-12 lg:row-start-2 lg:mt-12">{children}</div>
    </PageShell>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section id={slug(title)} className="scroll-mt-6">
      <h2 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h2>
      <div className="mt-3 max-w-[70ch] space-y-3 leading-7 text-secondary-foreground [&_strong]:text-foreground">{children}</div>
    </section>
  );
}

export function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5">{children}</ul>;
}

export function ContactLink() {
  return (
    <a href={`mailto:${LEGAL.contactEmail}`} className="font-semibold text-foreground underline decoration-input underline-offset-4 transition-colors [overflow-wrap:anywhere] hover:text-link">
      {LEGAL.contactEmail}
    </a>
  );
}

/** Small "Privacy · Terms" links for the sign-in card and the sidebar. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={cn("flex gap-5 text-sm text-muted-foreground", className)}>
      <Link href="/privacy" className="inline-flex min-h-8 items-center transition-colors hover:text-link hover:underline max-md:min-h-11">Privacy</Link>
      <Link href="/terms" className="inline-flex min-h-8 items-center transition-colors hover:text-link hover:underline max-md:min-h-11">Terms</Link>
    </p>
  );
}
