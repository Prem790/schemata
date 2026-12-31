"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { paperVar } from "@/lib/repo/palette";
import type { Step } from "@/lib/showcase/map";
import { Button } from "../ui/button";

/** How long the homepage's loop stays on a step: long enough to read its sentence. */
const STEP_MS = 3200;

type Point = { x: number; y: number };
const middle = (s: Step): Point => ({ x: s.box.x + s.box.width / 2, y: s.box.y + s.box.height / 2 });

/** Marks the step's arrow and part inside a map drawn by the server. */
function useLit(root: React.RefObject<HTMLElement | null>, step: number) {
  useEffect(() => {
    root.current?.querySelectorAll<SVGElement>("[data-leg],[data-stop]").forEach((el) => {
      el.toggleAttribute("data-on", Number(el.dataset.leg ?? el.dataset.stop) === step);
    });
  }, [root, step]);
}

/** Moves a map inside its frame so that a point sits in the middle, without showing past the map's edges. */
function usePan(frame: React.RefObject<HTMLElement | null>, at: Point, size: { width: number; height: number }, when: (width: number) => boolean) {
  const { x, y } = at;
  useEffect(() => {
    const el = frame.current;
    const map = el?.querySelector<HTMLElement>("[data-pan]");
    if (!el || !map) return;
    const place = () => {
      if (!when(window.innerWidth)) return void (map.style.transform = "");
      const pad = 28;
      const clamp = (want: number, room: number, full: number) => (full + pad * 2 <= room ? (room - full) / 2 : Math.min(pad, Math.max(room - full - pad, want)));
      const scale = map.offsetWidth / size.width;
      const left = clamp(el.clientWidth / 2 - x * scale, el.clientWidth, size.width * scale);
      const top = clamp(el.clientHeight / 2 - y * scale, el.clientHeight, size.height * scale);
      map.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => watch.disconnect();
  }, [frame, x, y, size.width, size.height, when]);
}

const isPhone = (w: number) => w < 1024;
const always = () => true;

function Dot({ step }: { step: Step }) {
  return <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: paperVar(step.layer, "title") }} aria-hidden />;
}

/** The hero's map with its flow running, and the list of steps that keeps pace. `children`: the map. */
export function HeroRoute({ steps, title, repo, size, children }: { steps: Step[]; title: string; repo: string; size: { width: number; height: number }; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [seen, setSeen] = useState(true);
  useLit(root, step);
  usePan(frame, middle(steps[step]), size, isPhone);

  // Starts once the page is usable, unless the person asked for less motion.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => setPlaying(true), 2500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const watch = new IntersectionObserver(([e]) => setSeen(e.isIntersecting));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const running = playing && seen;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setStep((s) => (s + 1) % steps.length), STEP_MS);
    return () => clearInterval(t);
  }, [running, steps.length]);

  const now = steps[step];
  return (
    <div ref={root} className="hero-route" data-running={running}>
      <div ref={frame} className="slab-frame" role="img" aria-label={`Map of ${repo} with one flow lit: ${title}. ${steps.map((s) => s.label).join(", then ")}.`}>
        {children}
      </div>
      <section aria-label={`${title}, in ${repo}`} className="step-panel repo-paper">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold max-lg:text-sm max-lg:font-normal max-lg:text-secondary-foreground">{title}</h2>
            <p className="text-xs text-muted-foreground max-lg:hidden">{repo}</p>
          </div>
          <Button variant="outline" className="min-w-20 max-lg:h-11" onClick={() => setPlaying((p) => !p)}>
            {playing ? "Pause" : "Play"}
          </Button>
        </div>
        <ol className="mt-3 grid grid-flow-col grid-cols-2 grid-rows-4 gap-x-3 max-lg:hidden">
          {steps.map((s, i) => (
            <li key={s.part}>
              <button
                type="button"
                aria-current={i === step ? "step" : undefined}
                onClick={() => {
                  setPlaying(false);
                  setStep(i);
                }}
                className="step flex min-h-9 w-full items-center gap-2.5 rounded-sm px-3 text-left text-sm font-semibold transition-colors hover:bg-accent"
              >
                <Dot step={s} />
                <span className="truncate">{s.label}</span>
              </button>
            </li>
          ))}
        </ol>
        <p className="text-sm text-secondary-foreground lg:mt-3 lg:min-h-11 lg:px-3">
          <strong className="font-semibold text-foreground lg:hidden">{now.label}. </strong>
          <span className="max-lg:line-clamp-2">{now.action}</span>
        </p>
      </section>
    </div>
  );
}

/** One flow, a step at a time, with where each step was read from. */
export function Walkthrough({ steps, source, size, children }: { steps: Step[]; source: string; size: { width: number; height: number }; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(1);
  const now = steps[step];
  const before = steps[step - 1];
  const a = middle(now);
  const b = before ? middle(before) : a;
  useLit(root, step);
  usePan(frame, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, size, always);
  return (
    <div ref={root} className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-3xl border bg-card shadow-md lg:grid-cols-[minmax(0,1.7fr)_minmax(20rem,1fr)]">
      <div ref={frame} className="walk-frame repo-paper map-sheet" role="img" aria-label={before ? `The map at the arrow from ${before.label} to ${now.label}` : `The map at ${now.label}`}>
        <div data-pan className="walk-map">
          {children}
        </div>
      </div>
      <div className="flex flex-col p-6 max-lg:border-t lg:border-l lg:p-8">
        <p className="text-sm text-muted-foreground">
          Step {step + 1} of {steps.length}
        </p>
        <div aria-live="polite" className="min-h-60">
          <h3 className="mt-1 text-2xl font-semibold tracking-tight">{now.label}</h3>
          <p className="mt-3 text-secondary-foreground">{now.action}</p>
          {now.file && (
            <p className="mt-5 text-sm">
              <a href={`${source}${now.file}`} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-xs underline decoration-input underline-offset-4 hover:text-link">
                {now.file}
              </a>
            </p>
          )}
          <p className="mt-2 text-sm text-muted-foreground">{step ? `The arrow into it: ${now.evidence.charAt(0).toLowerCase()}${now.evidence.slice(1)}.` : `${now.evidence}.`}</p>
        </div>
        <div className="mt-auto flex gap-2 pt-6">
          <Button variant="secondary" size="lg" className="shrink-0 max-md:h-11" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
            <ArrowLeft aria-hidden /> Back
          </Button>
          <Button variant="secondary" size="lg" className="flex-1 max-md:h-11" onClick={() => setStep((s) => (s + 1) % steps.length)}>
            {step === steps.length - 1 ? "Start again" : "Next step"} {step < steps.length - 1 && <ArrowRight aria-hidden />}
          </Button>
        </div>
      </div>
    </div>
  );
}
