import type { MetadataRoute } from "next";

/** Lets phones "add to home screen" with the right name, colours and icons. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Schemata",
    short_name: "Schemata",
    description: "Describe a software system and get a checked design with every UML diagram.",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#6366f1",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
