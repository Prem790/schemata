import { repoRedirect } from "@/lib/repo/page";

/** /<owner>/<repo>/tree/main/src and other GitHub paths open the repository's page. */
export default function Page({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  return repoRedirect(params, "root");
}
