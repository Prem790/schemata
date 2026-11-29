import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Schemata",
  description: "Describe a software system and get validated UML diagrams.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
