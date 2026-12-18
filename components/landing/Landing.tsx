import Link from "next/link";
import { LegalLinks } from "@/components/LegalPage";
import { Logo, LogoMark, initials } from "@/components/Logo";
import { ThemeToggle } from "@/components/theme";
import { Button } from "@/components/ui/button";
import { LEGAL } from "@/lib/legal";
import type { SessionUser } from "@/lib/session";
import { DIAGRAM_GROUPS, DIAGRAM_LABELS } from "@/lib/uml/types";
import { DemoLazy } from "./DemoLazy";
import { DiagramThumb } from "./DiagramThumb";
import { LandingPrompt } from "./LandingPrompt";

/*
 * The signed-out home page. Rendered on the server; the only scripts are the prompt box, the theme switch and the
 * demo (loaded when scrolled near). The logo intro plays once per browser session.
 */

// Before the hero paints: skip the intro if it already played in this tab's session.
const INTRO_SCRIPT = `try{var k="schemata:intro";if(sessionStorage.getItem(k))document.documentElement.setAttribute("data-intro-seen","");else sessionStorage.setItem(k,"1")}catch(e){}`;

const STEPS = [
  {
    title: "Describe the system",
    body: "Write what it should do in a sentence or a paragraph, and pick the diagrams you want.",
  },
  {
    title: "Get a checked design",
    body: "Schemata plans the parts, data and flows, then checks the design for gaps and loose ends before anything is drawn.",
  },
  {
    title: "Every diagram, drawn to match",
    body: "Each diagram is drawn from that one design, so names and links agree across all of them. Ask for changes and it updates the lot.",
  },
];

const FAQ = [
  {
    q: "What does Schemata make?",
    a: "From one description it writes a software design (the parts, the data they keep and how they talk) and draws the UML diagrams you choose from 14 types. Thirteen of them are drawn by code from the same design, so a service has the same name in every diagram.",
  },
  {
    q: "Do I need an account?",
    a: "No. Without an account you get 3 designs a day; your chat stays in your browser tab and is gone when you close it. Sign up free with email, Google or GitHub to save your chats and every version of each design, and to make more designs each day. If you sign up partway through, the chat you have open is saved to your account.",
  },
  {
    q: "Can I change a design after it's made?",
    a: "Yes. Reply with what to change, like “add email alerts for missed appointments”, and Schemata updates the design and redraws the diagrams. Earlier versions stay in the chat.",
  },
  {
    q: "How do I get the diagrams out?",
    a: "Download any diagram as PNG, SVG or PlantUML, and most as Mermaid or draw.io too. A whole design downloads as a PDF, Markdown or a ZIP of everything. You can also share a read-only link and turn it off at any time.",
  },
  {
    q: "How long does it take?",
    a: "Usually under a minute. Diagrams appear one by one as they finish, so you can start reading straight away.",
  },
  {
    q: "What happens to what I type?",
    a: "Your prompts are sent to our AI provider (currently OpenAI) to make the design. We don't sell your data or use it for ads. Diagrams you rate, with their prompts and feedback, may be used to improve Schemata. The privacy policy has the details.",
  },
];

/** The home page for everyone. `account`: who is signed in (or null). `accounts`: false when the server has no
 * database (no accounts at all). `maxTypes`: diagram types a signed-in person may pick (guests get 4). */
export function Landing({ account, accounts, maxTypes }: { account: SessionUser | null; accounts: boolean; maxTypes: number }) {
  const signedIn = account !== null;
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <script dangerouslySetInnerHTML={{ __html: INTRO_SCRIPT }} />

      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight" aria-label="Schemata home">
          <Logo size={26} />
          <span>Schemata</span>
        </Link>
        <nav className="flex items-center gap-2" aria-label="Account">
          {signedIn ? (
            <>
              <span
                className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-[11px] font-semibold text-white"
                title={account.email}
                aria-label={`Signed in as ${account.name || account.email}`}
              >
                {account.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={account.image} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  initials(account.name || account.email)
                )}
              </span>
              <Button asChild size="sm">
                <Link href="/chat">Go to chats</Link>
              </Button>
            </>
          ) : accounts ? (
            <>
              {/* Signing in from here comes back here (?next=/). */}
              <Button asChild variant="ghost" size="sm">
                <Link href="/login?next=/">Log in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/signup?next=/">Sign up</Link>
              </Button>
            </>
          ) : (
            <Button asChild size="sm">
              <Link href="/chat">Open app</Link>
            </Button>
          )}
        </nav>
      </header>

      <main>
        {/* Hero: the logo draws itself, then the tagline, then the prompt box. */}
        <section className="canvas-grid relative">
          <div className="mx-auto flex max-w-3xl flex-col items-center px-4 pb-16 pt-12 text-center sm:pt-20">
            <LogoMark size={64} animated className="mb-7" />
            <h1 className="intro-rise intro-delay-1 text-4xl font-semibold tracking-[-0.035em] text-balance sm:text-6xl">
              Describe a system in one line.
            </h1>
            <p className="intro-rise intro-delay-1 mt-4 max-w-xl text-base text-pretty text-muted-foreground sm:text-lg">
              Schemata writes a checked software design and draws the UML diagrams you pick, all consistent with each other.
            </p>
            <div className="intro-rise intro-delay-2 mt-9 w-full">
              <LandingPrompt maxTypes={signedIn ? maxTypes : 4} />
              {accounts && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {signedIn
                    ? "Your designs are saved to your account."
                    : "Try it without an account: 3 free designs a day. Sign up free to save your chats."}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Demo */}
        <section className="mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-24" aria-labelledby="demo-title">
          <h2 id="demo-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            From a sentence to diagrams in under a minute
          </h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Diagrams appear as they finish. Every one is rendered and checked before you see it.
          </p>
          <div className="mt-8">
            <DemoLazy />
          </div>
        </section>

        {/* How it works: a real sequence, so it is numbered. */}
        <section className="border-y border-border bg-muted/40" aria-labelledby="how-title">
          <div className="mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-20">
            <h2 id="how-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              How it works
            </h2>
            <ol className="mt-10 grid gap-10 md:grid-cols-3 md:gap-8">
              {STEPS.map((s, i) => (
                <li key={s.title} className="relative">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                    {i + 1}
                  </span>
                  {/* Connector to the next step, like an edge between two nodes. */}
                  {i < STEPS.length - 1 && (
                    <span aria-hidden className="absolute top-[18px] left-12 hidden h-0.5 w-[calc(100%-1rem)] bg-primary/30 md:block" />
                  )}
                  <h3 className="mt-4 font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Gallery of the 14 diagram types, grouped the way UML groups them. */}
        <section className="mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-24" aria-labelledby="types-title">
          <h2 id="types-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            All 14 UML diagram types
          </h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Pick the ones you need for each request. Each comes with a one-line note on how to read it.
          </p>
          <div className="mt-10 space-y-10">
            {DIAGRAM_GROUPS.map((g) => (
              <div key={g.name}>
                <h3 className="text-sm font-semibold text-muted-foreground">{g.name}</h3>
                <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {g.types.map(({ type, hint }) => (
                    <li key={type} className="rounded-xl border border-border bg-card p-3">
                      <DiagramThumb type={type} className="h-auto w-full text-foreground/70" />
                      <p className="mt-2 text-sm font-medium">{DIAGRAM_LABELS[type]}</p>
                      <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{hint}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ: native disclosure, works without JavaScript. */}
        <section className="border-t border-border" aria-labelledby="faq-title">
          <div className="mx-auto grid max-w-5xl gap-8 px-4 py-16 sm:px-6 sm:py-20 md:grid-cols-[1fr_2fr]">
            <h2 id="faq-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Questions
            </h2>
            <div className="divide-y divide-border border-y border-border">
              {FAQ.map((f) => (
                <details key={f.q} className="group py-4">
                  <summary className="flex list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span aria-hidden className="text-xl leading-none text-muted-foreground transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-2 max-w-prose text-sm leading-relaxed text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Last call to action */}
        <section className="canvas-grid border-t border-border">
          <div className="mx-auto flex max-w-3xl flex-col items-center px-4 py-16 text-center sm:py-20">
            <h2 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Draw your next system</h2>
            <p className="mt-2 text-muted-foreground">Free to start. Your designs stay in your account.</p>
            <div className="mt-6 flex gap-2">
              {signedIn || !accounts ? (
                <Button asChild size="lg">
                  <Link href="/chat">{signedIn ? "Go to chats" : "Open app"}</Link>
                </Button>
              ) : (
                <>
                  <Button asChild size="lg">
                    <Link href="/signup?next=/">Create an account</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link href="/login?next=/">Log in</Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-2">
            <Logo size={20} />
            <span>
              © {new Date().getFullYear()} {LEGAL.operator}
            </span>
          </div>
          <div className="flex items-center gap-4">
            <LegalLinks className="text-sm text-muted-foreground" />
            <a href={`mailto:${LEGAL.contactEmail}`} className="hover:text-foreground hover:underline">
              Contact
            </a>
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  );
}
