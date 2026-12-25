import { FunnelLink } from "@/components/FunnelLink";
export { SiteFeedback } from "@/components/SiteFeedback";
import Link from "next/link";
import { Menu, ArrowUpRight } from "lucide-react";
import { Logo } from "@/components/Logo";
import { LegalLinks } from "@/components/LegalPage";
import { ThemeToggle } from "@/components/theme";

export function Wordmark() {
  return (
    <Link
      className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight"
      href="/"
      aria-label="Schemata home"
    >
      <Logo size={32} />
      Schemata
    </Link>
  );
}

export function SideAccess() {
  return (
    <details className="side-access">
      <summary aria-label="Navigation menu">
        <Menu size={20} />
      </summary>
      <nav aria-label="Shortcuts">
        <strong>Workspace</strong>
        <Link href="/">Map a repository</Link>
        <Link href="/repos">Repository gallery</Link>
        <FunnelLink intent="design_uml" href="/#design">Design a system</FunnelLink>
        <Link href="/chat">Design chats</Link>
        <Link href="/#questions">Help</Link>
        <ThemeToggle />
      </nav>
    </details>
  );
}
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-width">
        <Wordmark />
        <Link href="/repos">Repositories</Link>
        <FunnelLink intent="design_uml" href="/#design">UML designer</FunnelLink>
        <Link href="/#questions">Help</Link>
        <LegalLinks className="text-sm" />
        <ThemeToggle />
      </div>
    </footer>
  );
}
