import type { Metadata } from "next";
import { repoMetadata, repoPage } from "@/lib/repo/page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ owner: string; repo: string }> };

/** schemata.co.in/<owner>/<repo>: the same address as on GitHub, with github.com swapped for schemata.co.in. */
export default function Page({ params }: Props) {
  return repoPage(params, "root");
}

export function generateMetadata({ params }: Props): Promise<Metadata> {
  return repoMetadata(params, "root");
}
