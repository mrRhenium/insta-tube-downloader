import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "InstaTube – YouTube & Instagram downloader",
    short_name: "InstaTube",
    description: "Download YouTube, YouTube Music and Instagram Reels videos or audio in every quality.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0b14",
    theme_color: "#0b0b14",
    categories: ["utilities", "multimedia"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "YouTube downloader", short_name: "YouTube", url: "/youtube", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Instagram downloader", short_name: "Instagram", url: "/instagram", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
