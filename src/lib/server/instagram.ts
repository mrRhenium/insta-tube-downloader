import { TTLCache } from "@/lib/server/cache";
import { AppError } from "@/lib/server/errors";
import { rapidApiEnabled, rapidInstagram } from "@/lib/server/rapidapi";
import { probe } from "@/lib/server/stream";
import type { DownloadOption, MediaInfo } from "@/types";

export interface InstagramSource {
  url: string;
  size: number | null;
  ext: string;
  mime: string;
  option: DownloadOption;
  /** When set, the file is produced from `url` instead of downloaded as-is. */
  transform?: "extract-audio";
}

export interface ResolvedInstagram {
  info: MediaInfo;
  sources: Map<string, InstagramSource>;
}

const cache = new TTLCache<ResolvedInstagram>(10 * 60_000);

const USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function fetchEmbed(code: string, kind: "reel" | "p"): Promise<string> {
  const res = await fetch(`https://www.instagram.com/${kind}/${code}/embed/captioned/`, {
    headers: { "user-agent": USER_AGENT, "accept-language": "en-US,en;q=0.9" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) throw new AppError("This post wasn't found. Check the link.", 404, "ig_missing");
  if (!res.ok) throw new AppError("Instagram didn't respond. Please try again.", 502, "ig_error");
  return res.text();
}

async function loadMedia(code: string): Promise<any> {
  let html = "";
  let match: RegExpMatchArray | null = null;

  // Instagram sometimes answers a server without the post data; a retry (alternating the
  // /reel/ and /p/ embed forms) usually gets it.
  for (let attempt = 0; attempt < 4 && !match; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 400 * attempt));
    try {
      html = await fetchEmbed(code, attempt % 2 === 0 ? "reel" : "p");
      match = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
    } catch (err) {
      if (err instanceof AppError && err.code === "ig_missing") throw err;
      if (attempt === 3) {
        if (err instanceof AppError) throw err;
        throw new AppError("Couldn't reach Instagram. Please try again in a moment.", 502, "ig_unreachable");
      }
    }
  }

  if (!match) {
    throw new AppError(
      "Instagram didn't return this post. It may be private, deleted, or Instagram is blocking our server.",
      404,
      "ig_no_data",
    );
  }
  try {
    const ctx = JSON.parse(JSON.parse(`"${match[1]}"`));
    const media = ctx?.gql_data?.shortcode_media;
    if (!media) throw new Error("no media");
    return media;
  } catch {
    throw new AppError(
      "This post is private, deleted or restricted, so it can't be downloaded.",
      404,
      "ig_private",
    );
  }
}

async function safeProbe(url: string): Promise<number | null> {
  try {
    return (await probe(url)).total;
  } catch {
    return null;
  }
}

interface Normalized {
  title: string;
  author: string;
  duration: number | null;
  thumbnail: string | null;
  raw: Array<{ id: string; kind: "video" | "image"; label: string; url: string }>;
  /** The post is a video/reel but Instagram's data had no link to the video file. */
  videoMissing?: boolean;
}

/** Turns Instagram's embed data into our simple shape. */
function fromEmbed(media: any): Normalized {
  const caption: string = media.edge_media_to_caption?.edges?.[0]?.node?.text ?? "";
  const author: string = media.owner?.username ?? "";
  const title =
    caption.split("\n")[0].trim().slice(0, 110) ||
    (media.is_video ? `Instagram Reel${author ? ` by @${author}` : ""}` : `Instagram post${author ? ` by @${author}` : ""}`);

  const raw: Normalized["raw"] = [];
  const children: any[] = media.edge_sidecar_to_children?.edges?.map((e: any) => e.node) ?? [];
  if (children.length > 0) {
    children.forEach((c, i) => {
      if (c.is_video && c.video_url) raw.push({ id: `item-${i}`, kind: "video", label: `Video ${i + 1}`, url: c.video_url });
      else if (c.display_url) raw.push({ id: `item-${i}`, kind: "image", label: `Photo ${i + 1}`, url: c.display_url });
    });
  } else {
    if (media.is_video && media.video_url) {
      raw.push({ id: "video", kind: "video", label: "Original quality", url: media.video_url });
    }
    if (media.display_url) {
      raw.push({ id: "image", kind: "image", label: media.is_video ? "Cover image" : "Photo", url: media.display_url });
    }
  }

  const hasVideoItem = raw.some((r) => r.kind === "video");
  const isVideoPost = Boolean(media.is_video) || children.some((c) => c.is_video);
  return {
    title,
    author: author ? `@${author}` : "",
    duration: media.video_duration ? Number(media.video_duration) : null,
    thumbnail: media.display_url ?? null,
    raw,
    videoMissing: isVideoPost && !hasVideoItem,
  };
}

/**
 * Reads the post straight from Instagram first (free). If Instagram refuses our server,
 * the RapidAPI service is used as a backup when a key is configured.
 */
async function loadNormalized(code: string): Promise<Normalized> {
  let local: Normalized | null = null;
  let localError: unknown = null;
  try {
    local = fromEmbed(await loadMedia(code));
    // Instagram often sends a reel's details without the video link (only the cover image).
    // That is not a real answer, so ask the API for the video.
    if (!local.videoMissing) return local;
  } catch (err) {
    localError = err;
  }

  if (rapidApiEnabled()) {
    try {
      const api = await rapidInstagram(code);
      return {
        title: api.title,
        author: api.author ? `@${api.author.replace(/^@/, "")}` : "",
        duration: api.duration ?? local?.duration ?? null,
        thumbnail: api.thumbnail ?? local?.thumbnail ?? null,
        raw: api.items,
      };
    } catch (err) {
      console.error("RapidAPI Instagram failed:", err instanceof Error ? err.message : err);
    }
  }

  // The API couldn't help: show whatever Instagram gave us (e.g. the cover image) if anything.
  if (local) return local;
  throw localError;
}

export async function resolveInstagram(code: string): Promise<ResolvedInstagram> {
  const cached = cache.get(code);
  if (cached) return cached;

  const { title, author, duration, thumbnail, raw } = await loadNormalized(code);

  if (raw.length === 0) {
    throw new AppError("No downloadable media was found in this post.", 404, "ig_no_media");
  }

  const sizes = await Promise.all(raw.map((r) => safeProbe(r.url)));
  const sources = new Map<string, InstagramSource>();
  raw.forEach((r, i) => {
    const ext = r.kind === "video" ? "mp4" : "jpg";
    const option: DownloadOption = {
      id: r.id,
      kind: r.kind,
      label: r.label,
      ext,
      size: sizes[i],
      hasAudio: r.kind === "video",
      note: r.kind === "video" ? "Video + sound" : "Image",
    };
    sources.set(r.id, { url: r.url, size: sizes[i], ext, mime: r.kind === "video" ? "video/mp4" : "image/jpeg", option });
  });

  // Reels carry their audio inside the video file; offer it on its own (extracted, not re-encoded).
  const main = sources.get("video");
  if (main) {
    const approx = duration ? Math.round((96_000 * duration) / 8) : null;
    sources.set("audio", {
      url: main.url,
      size: approx,
      ext: "m4a",
      mime: "audio/mp4",
      transform: "extract-audio",
      option: {
        id: "audio",
        kind: "audio",
        label: "Audio only",
        ext: "m4a",
        size: approx,
        sizeApprox: approx != null,
        hasAudio: true,
        note: "AAC · extracted from the reel",
      },
    });
  }

  for (const s of sources.values()) {
    s.option.src = s.url;
    if (s.transform) s.option.transform = s.transform;
  }

  const options = [...sources.values()].map((s) => s.option);
  const info: MediaInfo = {
    platform: "instagram",
    id: code,
    title,
    author,
    duration,
    thumbnail,
    options,
    defaultKind: options.some((o) => o.kind === "video") ? "video" : "image",
  };

  const value = { info, sources };
  cache.set(code, value);
  return value;
}
