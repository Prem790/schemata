import { linkCard } from "@/lib/og/card";
import { BUILT_IN } from "@/lib/showcase/map";

// The link-preview image for chats and social posts (built once, at build time). The map is the homepage's own.
export const alt = "Schemata. Map the repo. Design the rest.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return linkCard({
    title: ["Map the repo.", "Design the rest."],
    titleSize: 62,
    line: "Follow a request through real code, or describe an idea and get the UML for it.",
    foot: "schemata.co.in",
    map: BUILT_IN.card,
  });
}
