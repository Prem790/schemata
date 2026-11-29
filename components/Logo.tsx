/** Schemata mark: three linked boxes, like a tiny diagram. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id="schemata-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#schemata-logo)" />
      <path d="M11 11.5h10M11 11.5v9M11 20.5h10" stroke="white" strokeOpacity="0.75" strokeWidth="1.6" fill="none" />
      <rect x="6.5" y="8" width="9" height="7" rx="2" fill="white" />
      <rect x="18" y="8.5" width="7.5" height="6" rx="1.8" fill="white" fillOpacity="0.85" />
      <rect x="18" y="17.5" width="7.5" height="6" rx="1.8" fill="white" fillOpacity="0.85" />
    </svg>
  );
}

export function initials(nameOrEmail: string): string {
  const words = nameOrEmail.split("@")[0].split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
}
