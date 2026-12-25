import { FunnelLink } from "@/components/FunnelLink";
import Link from "next/link";
import {
  ArrowUpRight,
  GitBranch,
  Workflow,
  FileCode2,
  Route,
  MessageSquareText,
} from "lucide-react";
import { LandingSession, LandingAccount, DesignPrompt } from "./LandingSession";
import { RepoInput } from "@/components/repo/RepoInput";
import { DeferredStack } from "./DeferredStack";
import { SiteFeedback, SideAccess, SiteFooter, Wordmark } from "./SiteNav";

const examples = [
  [
    "psf/requests",
    "Trace an HTTP request from the public API to the transport adapter.",
    "Python",
  ],
  [
    "fastapi/fastapi",
    "Follow a route through dependency injection and response handling.",
    "Python",
  ],
  [
    "expressjs/express",
    "Explore how an application dispatches requests to the router.",
    "JavaScript",
  ],
];
const questions = [
  [
    "Which repositories can I open?",
    "Paste a public GitHub URL or owner/repository. Schemata opens a saved diagram when available. For a new repository, review the preview and select Generate diagram.",
  ],
  [
    "Where do the arrows come from?",
    "Schemata combines code analysis with AI interpretation. Select a component to inspect incoming and outgoing links, see the evidence, and open files at the analysed commit. Inferred connections can be wrong.",
  ],
  [
    "Can I use Schemata without signing up?",
    "Yes. Explore existing maps for free. Guests can generate one new repository map per day and ask three questions per network per day. Signing in gives you more analyses and saves your questions.",
  ],
  [
    "Can I design something from scratch?",
    "Yes. Describe a system in the UML designer, choose the diagrams you need and refine the result in chat. Guests can make three designs per day.",
  ],
  [
    "How do I share a map?",
    "Copy the repository link, add a README badge or embed the interactive diagram. Download a map as SVG, PNG or Mermaid, or save the repository guide as Markdown.",
  ],
];
export function Landing({ maxTypes }: { maxTypes: number }) {
  return (
    <LandingSession>
      <div className="launch">
        <header className="site-header">
          <div className="site-width">
            <SideAccess />
            <Wordmark />
            <nav aria-label="Primary">
              <Link href="/repos">Repositories</Link>
              <FunnelLink intent="design_uml" href="#design">
                UML designer
              </FunnelLink>
              <a href="#questions">FAQ</a>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <SiteFeedback />
              <LandingAccount />
            </div>
          </div>
        </header>
        <main>
          <section className="hero">
            <div className="site-width hero-inner">
              <div className="hero-copy">
                <div className="eyebrow">
                  <GitBranch size={16} /> Repository explorer
                </div>
                <h1>
                  See the system
                  <br />
                  <em>behind the code.</em>
                </h1>
                <p>
                  Turn a public GitHub repository into an interactive
                  architecture map. Trace execution paths and ask questions with
                  links to the source.
                </p>
                <RepoInput className="hero-input" />
                <div className="try-links">
                  Try{" "}
                  <FunnelLink intent="try_example" href="/psf/requests">
                    psf/requests
                  </FunnelLink>
                  <FunnelLink intent="try_example" href="/fastapi/fastapi">
                    fastapi/fastapi
                  </FunnelLink>
                </div>
              </div>
              <DeferredStack>
                <figure className="stack-preview" aria-hidden="true">
                  <svg
                    viewBox="0 0 580 490"
                    fill="none"
                    stroke="#27553e"
                    strokeLinejoin="round"
                  >
                    {[365, 246, 127].map((y) => (
                      <g key={y} transform={"translate(290 " + y + ")"}>
                        <path
                          d="M-166 0 0 88 166 0V14L0 102 -166 14Z"
                          fill="#71997e"
                        />
                        <path d="M-166 0 0 -88 166 0 0 88Z" fill="#dcebd2" />
                        <path d="M-49 0 0 -26 49 0 0 26Z" fill="#9dc28b" />
                      </g>
                    ))}
                  </svg>
                  <figcaption>
                    <span>01 / 03</span>
                    <span>The client sends an HTTP request.</span>
                  </figcaption>
                </figure>
              </DeferredStack>
            </div>
          </section>
          <section className="site-width catalog" id="explore">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2>Explore a codebase</h2>
              <Link
                className="inline-flex items-center gap-2 text-sm font-medium text-primary"
                href="/repos"
              >
                View gallery <ArrowUpRight size={16} />
              </Link>
            </div>
            <div className="sample-grid">
              {examples.map(([slug, desc, lang], i) => {
                const Icon = [Route, Workflow, FileCode2][i];
                return (
                  <FunnelLink intent="try_example" key={slug} href={"/" + slug}>
                    <div className="flex items-center justify-between">
                      <Icon size={25} strokeWidth={1.6} />
                      <ArrowUpRight size={19} />
                    </div>
                    <h3>{slug}</h3>
                    <p>{desc}</p>
                    <small>{lang}</small>
                  </FunnelLink>
                );
              })}
            </div>
          </section>
          <section id="design" className="designer">
            <div className="mx-auto max-w-3xl px-4 text-center">
              <div className="eyebrow justify-center">
                <Workflow size={17} /> UML designer
              </div>
              <h2>Design a system from scratch</h2>
              <p>
                Describe your idea and choose the diagrams you need. Refine them
                together in chat.
              </p>
              <DesignPrompt maxTypes={maxTypes} />
            </div>
          </section>
          <section className="site-width questions" id="questions">
            <div>
              <div className="eyebrow">
                <MessageSquareText size={16} /> Help
              </div>
              <h2>Common questions</h2>
            </div>
            <div>
              {questions.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </section>
        </main>
        <SiteFooter />
      </div>
    </LandingSession>
  );
}
