import { PageShell, PageTitle } from "./PageShell";

/** A page with nothing to show: what happened, and what to do next. `children` are the actions. */
export function StatusPage({ title, text, children }: { title: string; text: React.ReactNode; children: React.ReactNode }) {
  return (
    <PageShell next="/" className="flex max-w-3xl flex-col justify-center">
      <PageTitle>{title}</PageTitle>
      <p className="mt-4 max-w-[34rem] text-secondary-foreground sm:text-lg sm:leading-7">{text}</p>
      <div className="mt-8 flex flex-wrap gap-3">{children}</div>
    </PageShell>
  );
}
