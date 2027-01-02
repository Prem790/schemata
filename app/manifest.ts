import type { MetadataRoute } from "next";

/** Lets phones "add to home screen" with the right name, colours and icons. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Schemata",
    short_name: "Schemata",
    description: "Map public GitHub repositories, follow their flows, and design new systems with UML diagrams.",
    start_url: "/",
    display: "standalone",
    background_color: "#0a0e15",
    theme_color: "#0a0e15",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
