import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { enabledSocialProviders } from "@/lib/auth/server";
import { dbEnabled } from "@/lib/db/pool";
import { currentUser } from "@/lib/session";
import { SettingsPanel } from "@/components/SettingsPanel";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!dbEnabled()) redirect("/chat");
  const user = await currentUser(new Request("http://localhost/settings", { headers: await headers() }));
  if (!user) redirect("/login?next=/settings");
  const { error } = await searchParams;
  return <SettingsPanel user={user} providers={enabledSocialProviders()} linkError={error ?? null} />;
}
