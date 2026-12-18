import { useId } from "react";
import { BRAND_FROM, BRAND_TO, MARK } from "@/lib/brand";

type LogoProps = {
  size?: number;
  /** Draw the route on and pop the nodes in (about 1.5 s). Skipped when the visitor prefers reduced motion. */
  animated?: boolean;
  className?: string;
};

function Gradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor={BRAND_FROM} />
        <stop offset="1" stopColor={BRAND_TO} />
      </linearGradient>
    </defs>
  );
}

/** The route and its three nodes. `hollow` fills the middle node so it reads as a ring. */
function Mark({ stroke, hollow }: { stroke: string; hollow: string }) {
  const [a, b, c] = MARK.nodes;
  return (
    <>
      <path
        className="logo-route"
        d={MARK.route}
        pathLength={1}
        fill="none"
        stroke={stroke}
        strokeWidth={MARK.routeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="logo-node logo-node-1" cx={a.cx} cy={a.cy} r={a.r} fill={stroke} />
      <circle className="logo-node logo-node-2" cx={b.cx} cy={b.cy} r={b.r} style={{ fill: hollow }} stroke={stroke} strokeWidth={b.ring} />
      <circle className="logo-node logo-node-3" cx={c.cx} cy={c.cy} r={c.r} fill={stroke} />
    </>
  );
}

function classes(animated: boolean, className?: string) {
  return ["shrink-0", animated ? "logo-anim" : "", className ?? ""].filter(Boolean).join(" ");
}

/** App icon: white mark on the brand gradient. */
export function Logo({ size = 24, animated = false, className }: LogoProps) {
  const id = `schemata-logo-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox={MARK.viewBox} aria-hidden className={classes(animated, className)}>
      <Gradient id={id} />
      <rect width="64" height="64" rx={MARK.tileRadius} fill={`url(#${id})`} />
      <Mark stroke="#fff" hollow={`url(#${id})`} />
    </svg>
  );
}

/** The mark alone in the brand gradient, for placing straight on the page background (light or dark). */
export function LogoMark({ size = 24, animated = false, className }: LogoProps) {
  const id = `schemata-mark-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox={MARK.viewBox} aria-hidden className={classes(animated, className)}>
      <Gradient id={id} />
      <Mark stroke={`url(#${id})`} hollow="var(--background)" />
    </svg>
  );
}

export function initials(nameOrEmail: string): string {
  const words = nameOrEmail.split("@")[0].split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
