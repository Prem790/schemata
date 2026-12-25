import { Landing } from "@/components/landing/Landing";
import { config } from "@/lib/config";

export default function Home() {
  return <Landing maxTypes={config.maxDiagrams} />;
}
