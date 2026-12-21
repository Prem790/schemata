import { OG_SIZE, repoOgImage } from "@/lib/repo/ogImage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Architecture diagram of a GitHub repository";

export default function Image({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  return repoOgImage(params);
}
