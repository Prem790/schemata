import localFont from "next/font/local";

/**
 * Fonts served from our own domain, Latin letters only. Licence: app/fonts/OFL.txt.
 * globals.css turns these variables into font-sans, font-display and font-mono.
 */
const sans = localFont({
  src: "./fonts/funnel-sans.woff2",
  weight: "300 800",
  variable: "--font-funnel-sans",
  display: "swap",
});

const display = localFont({
  src: "./fonts/funnel-display.woff2",
  weight: "300 800",
  variable: "--font-funnel-display",
  display: "swap",
});

/** Only for code, file paths and commit ids, so it isn't preloaded. */
const mono = localFont({
  src: "./fonts/ibm-plex-mono-500.woff2",
  weight: "500",
  variable: "--font-plex-mono",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const fontVariables = [sans.variable, display.variable, mono.variable].join(" ");
