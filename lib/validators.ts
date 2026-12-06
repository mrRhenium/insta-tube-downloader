import type { Platform } from "./types";

export interface ParsedLink {
  platform: Platform;
  /** YouTube video id, or Instagram shortcode. */
  id: string;
  isMusic?: boolean;
}

const YT_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);
const IG_HOSTS = new Set(["instagram.com", "www.instagram.com", "m.instagram.com", "instagr.am"]);
const YT_ID = /^[\w-]{11}$/;
const IG_CODE = /^[\w-]{5,30}$/;

function toUrl(input: string): URL | null {
  const trimmed = input.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    return new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
}

export function parseYouTube(input: string): ParsedLink | null {
  const url = toUrl(input);
  if (!url || !YT_HOSTS.has(url.hostname.toLowerCase())) return null;
  const host = url.hostname.toLowerCase();
  const isMusic = host === "music.youtube.com";
  let id: string | null = null;

  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (url.pathname === "/watch") {
    id = url.searchParams.get("v");
  } else {
    const m = url.pathname.match(/^\/(?:shorts|live|embed|v)\/([\w-]{11})/);
    id = m ? m[1] : null;
  }
  return id && YT_ID.test(id) ? { platform: "youtube", id, isMusic } : null;
}

export function parseInstagram(input: string): ParsedLink | null {
  const url = toUrl(input);
  if (!url || !IG_HOSTS.has(url.hostname.toLowerCase())) return null;
  const m = url.pathname.match(/\/(?:reel|reels|p|tv)\/([\w-]+)/);
  return m && IG_CODE.test(m[1]) ? { platform: "instagram", id: m[1] } : null;
}

export function parseLink(input: string): ParsedLink | null {
  return parseYouTube(input) ?? parseInstagram(input);
}

/** Looks like a link to the given platform's site (even if it isn't a downloadable item). */
export function isHostOf(input: string, platform: Platform): boolean {
  const url = toUrl(input);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return (platform === "youtube" ? YT_HOSTS : IG_HOSTS).has(host);
}
