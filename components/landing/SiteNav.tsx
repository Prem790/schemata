import Link from "next/link";
import { FunnelLink } from "@/components/FunnelLink";
import { LegalLinks } from "@/components/LegalPage";
import { Logo } from "@/components/Logo";
import { SiteFeedback } from "@/components/SiteFeedback";
import { ThemeToggle } from "@/components/theme";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-width">
        <Link className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight" href="/" aria-label="Schemata home">
          <Logo size={32} />
          Schemata
        </Link>
        <Link href="/repos">Gallery</Link>
        <FunnelLink intent="design_uml" href="/chat">
          Designer
        </FunnelLink>
        <Link href="/#build-kit">Build Kit</Link>
        <Link href="/#questions">Help</Link>
        <SiteFeedback className="font-medium hover:underline" />
        <LegalLinks className="text-sm" />
        <ThemeToggle />
      </div>
    </footer>
  );
}
