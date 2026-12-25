"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

const layers = [
  ["Interface", "The client sends an HTTP request."],
  ["Services", "The API routes the request to a service."],
  ["Storage", "The service reads the requested data."],
];
const plate =
  "M-158 -9 L-17 -84 Q0 -93 17 -84 L158 -9 Q175 0 158 9 L17 84 Q0 93 -17 84 L-158 9 Q-175 0 -158 -9Z";

function Module({ x, y }: { x: number; y: number }) {
  return (
    <g
      transform={`translate(${x} ${y})`}
      stroke="#193f32"
      strokeLinejoin="round"
    >
      <path d="M-32 -17 0 0 32 -17V4L0 21 -32 4Z" fill="#527f65" />
      <path d="M0 0 32 -17V4L0 21Z" fill="#214e40" />
      <path d="M-32 -17 0 -34 32 -17 0 0Z" fill="#e1f2bc" />
      <path d="M-13 -17 0 -24 13 -17 0 -10Z" strokeWidth="2" fill="#a4c78a" />
      <path d="M-25 -6 -12 1" stroke="#e3ff96" strokeWidth="3" />
    </g>
  );
}

export function StackPreview() {
  const [active, set] = useState(0);
  const ref = useRef<HTMLElement>(null);
  const [visible, show] = useState(false);
  const [enabled, run] = useState(false);
  const playing = enabled && visible;
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => show(entry.isIntersecting));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => run(!motion.matches);
    change();
    motion.addEventListener("change", change);
    return () => motion.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => set((i) => (i + 1) % 3), 3400);
    return () => clearInterval(timer);
  }, [playing]);
  return (
    <figure ref={ref} className="stack-preview" data-playing={playing}>
      <svg viewBox="0 0 580 490" aria-hidden="true" fill="none">
        <defs>
          <linearGradient id="surface" x2=".86" y2=".6">
            <stop stopColor="#fbfff0" />
            <stop offset="1" stopColor="#aecdb0" />
          </linearGradient>
          <linearGradient id="rim">
            <stop stopColor="#aac9a8" />
            <stop offset=".5" stopColor="#7aa089" />
            <stop offset=".51" stopColor="#497866" />
            <stop offset="1" stopColor="#234e3b" />
          </linearGradient>
          <linearGradient id="glass" x2="1" y2=".5">
            <stop stopColor="#35634b" />
            <stop offset="1" stopColor="#123a30" />
          </linearGradient>
          <pattern
            id="engrave"
            width="22"
            height="12"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M0 0 22 12 M0 12 22 0"
              stroke="#527460"
              strokeWidth=".6"
              opacity=".5"
            />
          </pattern>
          <filter id="ambient" x="-60%" width="220%" y="-90%" height="280%">
            <feGaussianBlur stdDeviation="17" />
          </filter>
        </defs>
        <g stroke="currentColor" opacity=".25" strokeDasharray="4 5">
          <path d="M39 278 330 433 559 311 M19 327 290 471 565 324 M100 176V377 M478 173V375 M290 20V475" />
          <path d="M61 233 464 19 M50 319 554 51 M530 237 125 22 M534 321 37 57" />
        </g>
        <g transform="translate(290 383)">
          <path d={plate} fill="#244e3d" opacity=".29" filter="url(#ambient)" />
        </g>
        {[2, 1, 0].map((i) => (
          <g key={i} transform={`translate(290 ${121 + i * 116})`}>
            <g className={"plane" + (i === active ? " lit" : "")}>
              <path
                d={plate}
                transform="translate(0 17)"
                fill="#143b30"
                opacity=".23"
                filter="url(#ambient)"
              />
              <path
                d="M-166.5 0V13Q-166 18 -158 22L-17 97Q0 106 17 97L158 22Q166 18 166.5 13V0Z"
                fill="url(#rim)"
                stroke="#193f32"
              />
              <path
                d={plate}
                fill={i === 1 ? "url(#glass)" : "url(#surface)"}
                stroke="#244f40"
                strokeWidth="1.5"
              />
              <path d={plate} fill="url(#engrave)" />
              <path
                d={plate}
                transform="scale(.94)"
                stroke={active === i ? "#dfff76" : "#f9ffe5"}
                strokeWidth={active === i ? 3 : 1}
                opacity=".9"
              />
              {[0, 1, 2].map((j) => (
                <circle
                  key={j}
                  cx={-128 + j * 8}
                  cy={32 + j * 4.25}
                  r="2"
                  fill="#ecffae"
                />
              ))}
              {i === 0 ? (
                <g transform="matrix(.89 .47 -.89 .47 0 -14)">
                  <rect
                    x="-83"
                    y="-57"
                    width="166"
                    height="114"
                    rx="9"
                    fill="#204a39"
                    stroke="#1d4634"
                    strokeWidth="2"
                  />
                  <rect
                    x="-89"
                    y="-63"
                    width="166"
                    height="114"
                    rx="9"
                    fill="#fbffef"
                    stroke="#17422f"
                    strokeWidth="2"
                  />
                  <path
                    d="M-89 -44H77 M-48 -44V51"
                    stroke="#28543d"
                    strokeWidth="2"
                  />
                  {[-78, -69, -60].map((x) => (
                    <circle key={x} cx={x} cy="-53" r="2.7" fill="#295d45" />
                  ))}
                  <path
                    d="M-79 -27h21m-21 12h14m-14 12h18"
                    stroke="#7da486"
                    strokeWidth="4"
                  />
                  <rect
                    x="-35"
                    y="-29"
                    width="96"
                    height="31"
                    rx="4"
                    fill="#bedc9d"
                  />
                  <path
                    d="M-34 15h66m-66 12h90m-90 12h52"
                    stroke="#376349"
                    strokeWidth="5"
                  />
                </g>
              ) : i === 1 ? (
                <>
                  <path
                    d="M-72 0 0 -38 72 0 0 38Z M-72 0H72"
                    stroke="#dcff84"
                    strokeWidth="2"
                    strokeDasharray="6 5"
                    className="packet"
                  />
                  <Module x={0} y={-29} />
                  <Module x={-71} y={9} />
                  <Module x={71} y={9} />
                  <Module x={0} y={43} />
                </>
              ) : (
                <>
                  {[-59, 0, 59].map((x, j) => (
                    <g
                      key={x}
                      transform={`translate(${x} ${j === 1 ? 34 : 0})`}
                    >
                      {[0, -13, -26].map((y) => (
                        <g
                          key={y}
                          transform={`translate(0 ${y})`}
                          stroke="#234936"
                        >
                          <path
                            d="M-31 -13V0a31 14 0 0 0 62 0v-13"
                            fill="url(#rim)"
                          />
                          <ellipse cy="-13" rx="31" ry="14" fill="#dcecc5" />
                          <circle cx="17" cy="5" r="2" fill="#edff87" />
                        </g>
                      ))}
                    </g>
                  ))}
                </>
              )}
            </g>
          </g>
        ))}
        <g stroke="currentColor" strokeWidth="1.1">
          {[
            "M395 98 454 64H533",
            "M161 249 102 213H32",
            "M403 373 454 401H546",
          ].map((d, i) => (
            <path key={d} d={d} opacity={active === i ? 1 : 0.56} />
          ))}
        </g>
        {[
          [395, 98],
          [161, 249],
          [403, 373],
        ].map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={active === i ? 6 : 4}
            stroke="#204b37"
            strokeWidth="2"
            fill={active === i ? "#dbff76" : "#faf9ec"}
          />
        ))}
      </svg>
      {layers.map(([name], i) => (
        <button
          key={i}
          aria-pressed={i === active}
          onClick={() => {
            set(i);
            run(false);
          }}
          className={"callout layer" + i}
        >
          {name}
        </button>
      ))}
      <figcaption>
        <button
          onClick={() => run(!playing)}
          aria-label={playing ? "Pause preview" : "Play preview"}
        >
          {playing ? <Pause size={13} /> : <Play size={13} />}
        </button>
        <span>0{active + 1} / 03</span>
        <span key={active}>{layers[active][1]}</span>
      </figcaption>
    </figure>
  );
}
