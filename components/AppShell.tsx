"use client";

import dynamic from "next/dynamic";
import { BrandLoader } from "./BrandLoader";

// The chat app's code (sign-in client, animation library, chat UI) is a separate download, so the landing page,
// which shares the "/" route, never loads it.
const App = dynamic(
  async () => {
    const [{ ChatApp }, { MotionProvider }] = await Promise.all([import("./ChatApp"), import("./motion")]);
    return function App() {
      return (
        <MotionProvider>
          <ChatApp />
        </MotionProvider>
      );
    };
  },
  { ssr: false, loading: () => <BrandLoader label="Opening Schemata…" /> },
);

export function AppShell() {
  return <App />;
}
