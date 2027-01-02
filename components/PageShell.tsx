import type { SessionUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { SiteFooter } from "./landing/SiteNav";
import { SiteHeader } from "./SiteHeader";

/** The frame of the ordinary pages (settings, shared designs, legal, errors): header, one column, footer. */
export function PageShell({ user, next, className, children }: { user?: SessionUser | null; next?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className="page-tint flex min-h-dvh flex-col">
      <SiteHeader user={user} next={next} />
      <main className={cn("mx-auto w-full flex-1 px-4 pt-6 pb-20 sm:px-8 lg:pt-10", className)}>{children}</main>
      <SiteFooter />
    </div>
  );
}

/** The title of such a page. */
export function PageTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h1 className={cn("text-[2.125rem] font-semibold leading-10 tracking-[-0.035em] text-balance [overflow-wrap:anywhere] sm:text-4xl", className)}>{children}</h1>;
}
