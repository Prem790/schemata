import Link from "next/link";
import type { SessionUser } from "@/lib/session";
import { HeaderAccount } from "./landing/HeaderAccount";
import { HeaderLinks, HeaderMenu } from "./HeaderLinks";
import { Logo } from "./Logo";

/**
 * The header of every page, signed in or not: Gallery, Designer and Build Kit, then the account. Phones get one menu
 * for the links that don't fit. `user`: who is signed in, when the page already knows (null: nobody); left out on
 * pages that are the same for everyone, which ask from the browser. `next`: where signing in comes back to, when that isn't this page.
 * `children`: a field that belongs to the page.
 */
export function SiteHeader({ user, next, children }: { user?: SessionUser | null; next?: string; children?: React.ReactNode }) {
  return (
    <header className="site-header">
      <HeaderMenu />
      <Link href="/" className="mr-2 flex min-h-11 items-center gap-2 font-display text-lg font-semibold tracking-tight lg:mr-6" aria-label="Schemata home">
        <Logo size={28} />
        <span>Schemata</span>
      </Link>
      <HeaderLinks />
      {children}
      <HeaderAccount user={user} next={next} className={children ? "max-lg:ml-auto" : "ml-auto"} />
    </header>
  );
}
