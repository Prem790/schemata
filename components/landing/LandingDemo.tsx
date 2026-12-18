"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check } from "lucide-react";

/*
 * The landing-page demo: a prompt types itself in, the four generation steps tick off, then a component diagram and
 * a sequence diagram draw themselves. Loops while on screen; shows the finished state for reduced motion.
 * Pure CSS animations driven by a phase number, no animation library.
 */

const PROMPT = "A clinic booking app: patients book a slot, doctors confirm it, and SMS reminders go out the day before.";
const STEPS = ["Understanding", "Designing", "Checking", "Drawing"];
const TYPE_MS = 28;
const STEP_MS = 420;
const DRAW_MS = 2600;
const HOLD_MS = 3200;

type Phase = { chars: number; steps: number; drawing: boolean };
const DONE: Phase = { chars: PROMPT.length, steps: STEPS.length, drawing: true };

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(m.matches);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

export default function LandingDemo() {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [cycle, setCycle] = useState(0);
  const [phase, setPhase] = useState<Phase>({ chars: 0, steps: 0, drawing: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (reduced) {
      setPhase(DONE);
      return;
    }
    if (!visible) return;
    const timers: number[] = [];
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));
    setPhase({ chars: 0, steps: 0, drawing: false });
    let t = 300;
    for (let i = 1; i <= PROMPT.length; i++) at((t += TYPE_MS), () => setPhase((p) => ({ ...p, chars: i })));
    t += 350;
    for (let s = 1; s <= STEPS.length; s++) at((t += STEP_MS), () => setPhase((p) => ({ ...p, steps: s })));
    at(t - STEP_MS, () => setPhase((p) => ({ ...p, drawing: true })));
    at(t + DRAW_MS + HOLD_MS, () => setCycle((c) => c + 1));
    return () => timers.forEach(clearTimeout);
  }, [visible, reduced, cycle]);

  const typing = phase.chars < PROMPT.length;

  return (
    <div ref={ref} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm" aria-hidden>
      {/* The prompt */}
      <div className="border-b border-border p-4 sm:p-5">
        <div className="flex items-end gap-3 rounded-xl border border-border bg-background px-4 py-3">
          <p className="min-h-[2.75rem] flex-1 text-sm leading-relaxed">
            {PROMPT.slice(0, phase.chars)}
            {typing && <span className="demo-caret" />}
          </p>
          <span
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
              typing ? "bg-muted text-muted-foreground" : "bg-foreground text-background"
            }`}
          >
            <ArrowUp size={16} strokeWidth={2.5} />
          </span>
        </div>
        <ol className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">
          {STEPS.map((s, i) => {
            const done = i < phase.steps;
            const active = i === phase.steps && !typing && phase.steps < STEPS.length;
            return (
              <li key={s} className={`flex items-center gap-1.5 ${done ? "text-foreground" : "text-muted-foreground"}`}>
                <span
                  className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                    done ? "border-primary bg-primary text-primary-foreground" : active ? "border-primary" : "border-border"
                  }`}
                >
                  {done && <Check size={10} strokeWidth={3} />}
                </span>
                {s}
              </li>
            );
          })}
        </ol>
      </div>

      {/* The diagrams */}
      <div key={cycle} className={`grid gap-px bg-border md:grid-cols-2 ${phase.drawing ? "demo-play" : "demo-wait"}`}>
        <figure className="bg-card p-4">
          <figcaption className="mb-2 text-xs text-muted-foreground">Component diagram</figcaption>
          <ComponentDemo />
        </figure>
        <figure className="bg-card p-4">
          <figcaption className="mb-2 text-xs text-muted-foreground">Sequence diagram</figcaption>
          <SequenceDemo />
        </figure>
      </div>
    </div>
  );
}

const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** A box that fades in at `delay` seconds. */
function Box({ x, y, w, h, label, delay, accent }: { x: number; y: number; w: number; h: number; label: string; delay: number; accent?: boolean }) {
  return (
    <g className="demo-pop" style={{ animationDelay: `${delay}s` }}>
      <rect x={x} y={y} width={w} height={h} rx={6} fill="var(--background)" stroke={accent ? "var(--primary)" : "currentColor"} strokeWidth={1.5} />
      <text x={x + w / 2} y={y + h / 2 + 4} textAnchor="middle" fontSize="11" fill="currentColor">
        {label}
      </text>
    </g>
  );
}

/** A connector that draws itself on at `delay` seconds. */
function Link({ d, delay, dashed }: { d: string; delay: number; dashed?: boolean }) {
  return (
    <path
      className={dashed ? "demo-fade" : "demo-draw"}
      style={{ animationDelay: `${delay}s` }}
      d={d}
      // pathLength rescales dashes too, so only the solid, drawn-on lines use it.
      pathLength={dashed ? undefined : 1}
      {...STROKE}
      strokeDasharray={dashed ? "4 4" : undefined}
    />
  );
}

function ComponentDemo() {
  return (
    <svg viewBox="0 0 300 200" className="h-auto w-full text-foreground">
      <Box x={95} y={6} w={110} h={30} label="Patient web app" delay={0} />
      <Link d="M150 36v26" delay={0.25} />
      <Box x={90} y={62} w={120} h={32} label="Booking API" delay={0.35} accent />
      <Link d="M90 78H50v56" delay={0.6} />
      <Link d="M150 94v40" delay={0.7} />
      <Link d="M210 78h40v56" delay={0.8} />
      <Box x={8} y={134} w={84} h={30} label="Scheduler" delay={0.9} />
      <Box x={110} y={134} w={80} h={30} label="Postgres" delay={1.0} />
      <Box x={208} y={134} w={84} h={30} label="SMS gateway" delay={1.1} />
      {/* The scheduler sends the reminders through the SMS gateway. */}
      <Link d="M50 164v22h200v-22" delay={1.3} />
    </svg>
  );
}

function SequenceDemo() {
  const cols = [
    { x: 50, label: "Patient" },
    { x: 150, label: "Booking API" },
    { x: 250, label: "Doctor" },
  ];
  const msgs = [
    { y: 70, from: 50, to: 150, label: "book slot", reply: false },
    { y: 100, from: 150, to: 250, label: "request confirm", reply: false },
    { y: 130, from: 250, to: 150, label: "confirmed", reply: true },
    { y: 160, from: 150, to: 50, label: "SMS reminder", reply: true },
  ];
  return (
    <svg viewBox="0 0 300 200" className="h-auto w-full text-foreground">
      {cols.map((c, i) => (
        <g key={c.label}>
          <Box x={c.x - 42} y={8} w={84} h={28} label={c.label} delay={i * 0.12} accent={i === 1} />
          <Link d={`M${c.x} 36V192`} delay={0.3 + i * 0.1} dashed />
        </g>
      ))}
      {msgs.map((m, i) => {
        const delay = 0.7 + i * 0.35;
        const dir = m.to > m.from ? -1 : 1;
        return (
          <g key={m.label}>
            <Link d={`M${m.from} ${m.y}H${m.to}`} delay={delay} dashed={m.reply} />
            <path
              className="demo-pop"
              style={{ animationDelay: `${delay + 0.25}s` }}
              d={`M${m.to + dir * 6} ${m.y - 4}L${m.to} ${m.y}L${m.to + dir * 6} ${m.y + 4}`}
              {...STROKE}
            />
            <text
              className="demo-pop"
              style={{ animationDelay: `${delay + 0.1}s` }}
              x={(m.from + m.to) / 2}
              y={m.y - 6}
              textAnchor="middle"
              fontSize="10"
              fill="var(--muted-foreground)"
            >
              {m.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
