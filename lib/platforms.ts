import type { Platform } from "./types";

export interface PlatformConfig {
  name: string;
  title: string;
  description: string;
  placeholder: string;
  accent: string;
  gradient: string;
  chips: string[];
  accepts: string;
}

export const PLATFORMS: Record<Platform, PlatformConfig> = {
  youtube: {
    name: "YouTube",
    title: "YouTube & YouTube Music",
    description: "Videos, Shorts and songs. Pick any available video quality or audio-only.",
    placeholder: "Paste a YouTube or YouTube Music link",
    accent: "#ff3b3b",
    gradient: "linear-gradient(135deg, #ff3b3b 0%, #b30000 100%)",
    chips: ["144p – 4K", "Audio M4A / WebM", "Shorts", "YT Music"],
    accepts: "youtube.com, youtu.be, music.youtube.com",
  },
  instagram: {
    name: "Instagram",
    title: "Instagram Reels",
    description: "Download public Reels and posts in original quality, plus cover images.",
    placeholder: "Paste an Instagram reel or post link",
    accent: "#e1306c",
    gradient: "linear-gradient(135deg, #feda75 0%, #fa7e1e 22%, #d62976 55%, #962fbf 78%, #4f5bd5 100%)",
    chips: ["Reels", "Original HD", "Photos", "Public posts"],
    accepts: "instagram.com/reel/…, /p/…",
  },
};
