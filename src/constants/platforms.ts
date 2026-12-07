import type { Platform } from "@/types";

export interface PlatformConfig {
  name: string;
  title: string;
  description: string;
  placeholder: string;
  accent: string;
  gradient: string;
  /** Darker gradient for buttons, so white text stays readable. */
  cta: string;
  /** How to get the link, shown before anything is pasted. */
  steps: string[];
  chips: string[];
  accepts: string;
}

export const PLATFORMS: Record<Platform, PlatformConfig> = {
  youtube: {
    name: "YouTube",
    title: "YouTube & YouTube Music",
    description: "Videos, Shorts and songs. Pick any available video quality or audio-only.",
    placeholder: "Paste YouTube link",
    accent: "#ff3b3b",
    gradient: "linear-gradient(135deg, #ff3b3b 0%, #b30000 100%)",
    cta: "linear-gradient(135deg, #ff4d4d 0%, #d10f2f 100%)",
    steps: [
      "Open the video or song in the YouTube or YouTube Music app.",
      "Tap Share, then Copy link.",
      "Come back here and tap Paste.",
    ],
    chips: ["144p – 4K", "Audio M4A / WebM", "Shorts", "YT Music"],
    accepts: "youtube.com, youtu.be, music.youtube.com",
  },
  instagram: {
    name: "Instagram",
    title: "Instagram Reels",
    description: "Download public Reels and posts in original quality, plus cover images.",
    placeholder: "Paste Instagram link",
    accent: "#e1306c",
    gradient: "linear-gradient(135deg, #feda75 0%, #fa7e1e 22%, #d62976 55%, #962fbf 78%, #4f5bd5 100%)",
    cta: "linear-gradient(135deg, #f58529 0%, #dd2a7b 50%, #8134af 100%)",
    steps: [
      "Open the reel or post in the Instagram app.",
      "Tap the Share (paper plane) icon, then Copy link.",
      "Come back here and tap Paste.",
    ],
    chips: ["Reels", "Original HD", "Photos", "Public posts"],
    accepts: "instagram.com/reel/…, /p/…",
  },
};
