import { headers } from "next/headers";
import { dbEnabled } from "@/lib/db/pool";
import { currentUser } from "@/lib/session";
import { ChatApp } from "./ChatApp";
import { MotionProvider } from "./motion";

// Resolve the session with this private page request so the composer can paint with the HTML.
export async function AppShell({ openId }: { openId?: string | null }) {
  const historyEnabled = dbEnabled();
  const user = historyEnabled ? await currentUser(new Request("http://localhost/chat", {headers:await headers()})) : null;
  return <MotionProvider><ChatApp session={{user,historyEnabled}} openId={openId} /></MotionProvider>;
}
