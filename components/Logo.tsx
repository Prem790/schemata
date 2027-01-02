import { MARK } from "@/lib/brand";
import { cn } from "@/lib/utils";

type LogoProps = {
  size?: number;
  className?: string;
};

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
        style={{ stroke }}
        strokeWidth={MARK.routeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="logo-node logo-node-1" cx={a.cx} cy={a.cy} r={a.r} style={{ fill: stroke }} />
      <circle className="logo-node logo-node-2" cx={b.cx} cy={b.cy} r={b.r} style={{ fill: hollow, stroke }} strokeWidth={b.ring} />
      <circle className="logo-node logo-node-3" cx={c.cx} cy={c.cy} r={c.r} style={{ fill: stroke }} />
    </>
  );
}

/** The app icon in the theme's main button colours: ink with a yellow mark in light, yellow with an ink mark in dark. */
export function Logo({ size = 24, className }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox={MARK.viewBox} aria-hidden className={cn("shrink-0", className)}>
      <rect width="64" height="64" rx={MARK.tileRadius} style={{ fill: "var(--primary)" }} />
      <Mark stroke="var(--primary-foreground)" hollow="var(--primary)" />
    </svg>
  );
}

/** The mark alone, for placing straight on the page background (light or dark). */
export function LogoMark({ size = 24, className }: LogoProps) {
  return (
    <svg width={size} height={size} viewBox={MARK.viewBox} aria-hidden className={cn("shrink-0", className)}>
      <Mark stroke="var(--foreground)" hollow="var(--background)" />
    </svg>
  );
}

export function initials(nameOrEmail: string): string {
  const words = nameOrEmail.split("@")[0].split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
