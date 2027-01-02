import Link from "next/link";
import { paperCss } from "@/lib/repo/palette";
import { SHOWCASE_REPO } from "@/lib/showcase/list";
import { liveShowcase } from "@/lib/showcase/live";
import { FlatMap, MapSource } from "./ShowMap";

/** Beside the sign-in form on wide screens: the homepage's real map with its flow lit, standing still. */
export async function AuthAside() {
  const { map: show } = await liveShowcase();
  return (
    <figure className="max-lg:hidden">
      <style dangerouslySetInnerHTML={{ __html: paperCss() }} />
      <div className="repo-paper map-paper auth-map" role="img" aria-label={`Map of ${SHOWCASE_REPO} with one flow lit: ${show.map.flow}`}>
        <MapSource show={show} />
        <FlatMap show={show} />
      </div>
      <figcaption className="mt-4 text-sm text-muted-foreground">
        {show.map.flow}, in{" "}
        <Link href={`/${SHOWCASE_REPO}`} prefetch={false} className="font-semibold text-foreground underline decoration-input underline-offset-4 transition-colors hover:text-link">
          {SHOWCASE_REPO}
        </Link>
      </figcaption>
    </figure>
  );
}
