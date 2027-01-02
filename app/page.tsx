import { Landing } from "@/components/landing/Landing";
import { config } from "@/lib/config";
import { liveShowcase } from "@/lib/showcase/live";

// Kept ready and made again at most every 10 minutes, so it follows the live maps and still opens when the database is down.
export const revalidate = 600;

export default async function Home() {
  const { map, pictures } = await liveShowcase();
  return <Landing maxTypes={config.maxDiagrams} show={map} pictures={pictures} />;
}
