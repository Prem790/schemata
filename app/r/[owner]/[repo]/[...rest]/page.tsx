import { repoRedirect } from "@/lib/repo/page";

export default function Page({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  return repoRedirect(params, "r");
}
