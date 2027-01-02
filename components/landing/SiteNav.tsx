import Link from "next/link";
import { FunnelLink } from "@/components/FunnelLink";
import { Logo } from "@/components/Logo";
import { SiteFeedback } from "@/components/SiteFeedback";
import { ThemeToggle } from "@/components/theme";
import { LEGAL } from "@/lib/legal";

const link = "inline-flex min-h-8 items-center rounded-sm transition-colors hover:text-link hover:underline max-md:min-h-11";

function Group({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="font-sans text-sm font-semibold">{name}</h2>
      <ul className="mt-2 text-sm text-secondary-foreground">
        {[children].flat().map((c, i) => (
          <li key={i}>{c}</li>
        ))}
      </ul>
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div>
        <div className="flex flex-col items-start gap-4">
          <Link className="inline-flex min-h-11 items-center gap-2 font-display text-lg font-semibold tracking-tight" href="/" aria-label="Schemata home">
            <Logo size={28} />
            Schemata
          </Link>
          <ThemeToggle />
        </div>
        <Group name="Product">
          <Link href="/repos" className={link}>
            Gallery
          </Link>
          <FunnelLink intent="design_uml" href="/chat" className={link}>
            Designer
          </FunnelLink>
          <Link href="/#build-kit" className={link}>
            Build Kit
          </Link>
        </Group>
        <Group name="Resources">
          <Link href="/#checked" className={link}>
            How maps are checked
          </Link>
          <Link href="/#compare" className={link}>
            Compare
          </Link>
          <Link href="/#questions" className={link}>
            Questions
          </Link>
        </Group>
        <Group name="Legal">
          <Link href="/privacy" className={link}>
            Privacy
          </Link>
          <Link href="/terms" className={link}>
            Terms
          </Link>
        </Group>
        <Group name="Contact">
          <SiteFeedback className={link} />
          <a href={`mailto:${LEGAL.contactEmail}`} className={link}>
            Email us
          </a>
        </Group>
      </div>
    </footer>
  );
}
