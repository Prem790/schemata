import type { Metadata } from "next";
import { repoMetadata, repoPage } from "@/lib/repo/page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ owner: string; repo: string }> };

/** /r/<owner>/<repo>: for owners whose name is one of Schemata's own pages (others redirect to /<owner>/<repo>). */
export default function Page({ params }: Props) {
  return repoPage(params, "r");
}

export function generateMetadata({ params }: Props): Promise<Metadata> {
  return repoMetadata(params, "r");
}
