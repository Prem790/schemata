import type { Metadata, Viewport } from "next";
import { Analytics } from "@/components/Analytics";
import { ThemeSync } from "@/components/ThemeSync";
import { Toaster } from "@/components/ui/sonner";
import { themeScript } from "@/lib/theme";
import { fontVariables } from "./fonts";
import "./globals.css";

const DESCRIPTION = "Map public GitHub repositories, trace execution flows and explore the source. Design new systems with UML diagrams.";

export const metadata: Metadata = {
  // Absolute base for link-preview image URLs. APP_URL is read directly so the build never needs it set.
  metadataBase: new URL(process.env.APP_URL || "https://schemata.co.in"),
  title: { default: "Schemata · Repository maps and UML diagrams", template: "%s · Schemata" },
  description: DESCRIPTION,
  applicationName: "Schemata",
  openGraph: { type: "website", siteName: "Schemata", title: "Schemata · Repository maps and UML diagrams", description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: "Schemata · Repository maps and UML diagrams", description: DESCRIPTION },
};

export const viewport: Viewport = {
  // Content can use the whole screen on phones with a notch; the composer keeps clear of it (safe-area padding).
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9eef6" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0e15" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        {/* Sets the light or dark class before the first paint, so the page never flashes the wrong theme. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body suppressHydrationWarning>
        <ThemeSync />
        {children}
        <Toaster />
        <Analytics />
      </body>
    </html>
  );
}
