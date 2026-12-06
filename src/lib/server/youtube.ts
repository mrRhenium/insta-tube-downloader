import { Innertube } from "youtubei.js";
import { TTLCache } from "@/lib/server/cache";
import { AppError } from "@/lib/server/errors";
import { probeDeep, YT_USER_AGENT } from "@/lib/server/stream";
import type { DownloadOption, MediaInfo } from "@/types";

export interface ResolvedSource {
  url: string;
  size: number | null;
  ext: string;
  mime: string;
  option: DownloadOption;
  /** When set, the file is produced from `url` instead of downloaded as-is. */
  transform?: "extract-audio";
}

export interface ResolvedYouTube {
  info: MediaInfo;
  sources: Map<string, ResolvedSource>;
}

const cache = new TTLCache<ResolvedYouTube>(10 * 60_000);
let innertube: Promise<Innertube> | null = null;

function getInnertube() {
  innertube ??= Innertube.create({
    retrieve_player: false,
    generate_session_locally: true,
    lang: "en",
  }).catch((err) => {
    innertube = null;
    throw err;
  });
  return innertube;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fmt = any;

/**
 * Fetches player data for one client. YouTube answers inconsistently (the ANDROID client only
 * includes the 360p file in some responses), so retry until the response has what we need.
 */
async function loadClient(yt: Innertube, id: string, client: "IOS" | "ANDROID") {
  const hasUsable = (info: Awaited<ReturnType<Innertube["getBasicInfo"]>>) =>
    client === "ANDROID"
      ? Boolean(info.streaming_data?.formats?.some((f: Fmt) => f.url))
      : Boolean(info.streaming_data?.adaptive_formats?.length);

  let best: Awaited<ReturnType<Innertube["getBasicInfo"]>> | null = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const info = await yt.getBasicInfo(id, { client });
      best = info;
      if (hasUsable(info)) return info;
    } catch {
      /* retry */
    }
  }
  return best;
}

function codecRank(mime: string): number {
  if (/avc1/.test(mime)) return 0;
  if (/av01/.test(mime)) return 1;
  if (/vp0?9/.test(mime)) return 2;
  return 3;
}

function bitrateOf(f: Fmt): number {
  return Number(f.average_bitrate ?? f.bitrate ?? 0);
}

export async function resolveYouTube(id: string, isMusic = false): Promise<ResolvedYouTube> {
  const cached = cache.get(id);
  if (cached) {
    return { ...cached, info: { ...cached.info, isMusic, defaultKind: isMusic ? "audio" : "video" } };
  }

  const yt = await getInnertube();
  const [ios, android] = await Promise.all([loadClient(yt, id, "IOS"), loadClient(yt, id, "ANDROID")]);
  const primary = ios ?? android;

  if (!primary) {
    throw new AppError(
      "Couldn't reach YouTube for this video right now. Please try again in a moment.",
      502,
      "yt_unreachable",
    );
  }

  const status = primary.playability_status?.status;
  const reason = primary.playability_status?.reason;
  const hasStreams = Boolean(
    ios?.streaming_data?.adaptive_formats?.length || android?.streaming_data?.formats?.length,
  );

  if (!hasStreams) {
    if (status === "LOGIN_REQUIRED") {
      throw new AppError(
        reason?.toLowerCase().includes("bot")
          ? "YouTube is asking our server to prove it's not a bot. Please try again later."
          : "This video is private, age-restricted or members-only, so it can't be downloaded.",
        403,
        "yt_login",
      );
    }
    if (status === "UNPLAYABLE" || status === "ERROR") {
      throw new AppError(reason || "This video is unavailable.", 404, "yt_unavailable");
    }
    if (status === "LIVE_STREAM_OFFLINE") {
      throw new AppError("This is a live stream that isn't available for download.", 400, "yt_live");
    }
    throw new AppError("No downloadable formats were found for this video.", 404, "yt_no_formats");
  }

  const basic = primary.basic_info;
  const duration = Number(basic.duration ?? 0) || null;
  const sources = new Map<string, ResolvedSource>();

  const add = (f: Fmt, kind: DownloadOption["kind"], label: string, ext: string, note?: string) => {
    if (!f.url) return;
    const itag = String(f.itag);
    if (sources.has(itag)) return;
    const real = f.content_length ? Number(f.content_length) : null;
    const approx = !real && duration && f.bitrate ? Math.round((Number(f.bitrate) * duration) / 8) : null;
    const size = real ?? approx;
    sources.set(itag, {
      url: f.url,
      size,
      ext,
      mime: String(f.mime_type ?? "").split(";")[0],
      option: {
        id: itag,
        kind,
        label,
        ext,
        size,
        sizeApprox: !real && approx != null,
        hasAudio: kind === "audio" || Boolean(f.has_audio),
        note,
      },
    });
  };

  // 1) Video that already contains sound (usually 360p).
  const muxed: Fmt[] = [
    ...(android?.streaming_data?.formats ?? []),
    ...(ios?.streaming_data?.formats ?? []),
  ].filter((f: Fmt) => f.has_video && f.has_audio && f.url);
  const muxedSeen = new Set<string>();
  for (const f of muxed) {
    const label = f.quality_label ?? `${f.height}p`;
    if (muxedSeen.has(label)) continue;
    muxedSeen.add(label);
    add(f, "video", label, f.mime_type?.includes("webm") ? "webm" : "mp4", "Video + sound");
  }

  // 2) Higher-quality video-only streams (one per resolution).
  const adaptive: Fmt[] = [
    ...(ios?.streaming_data?.adaptive_formats ?? []),
    ...(android?.streaming_data?.adaptive_formats ?? []),
  ].filter((f: Fmt) => f.url);

  const bestByLabel = new Map<string, Fmt>();
  for (const f of adaptive) {
    if (!f.has_video || f.has_audio) continue;
    const label: string = f.quality_label ?? `${f.height}p`;
    if (/hdr/i.test(label) || muxedSeen.has(label)) continue;
    const cur = bestByLabel.get(label);
    const mime = String(f.mime_type ?? "");
    if (
      !cur ||
      codecRank(mime) < codecRank(String(cur.mime_type ?? "")) ||
      (codecRank(mime) === codecRank(String(cur.mime_type ?? "")) && bitrateOf(f) > bitrateOf(cur))
    ) {
      bestByLabel.set(label, f);
    }
  }
  const videoOnly = [...bestByLabel.entries()].sort(
    (a, b) => Number(b[1].height ?? 0) - Number(a[1].height ?? 0) || b[0].localeCompare(a[0]),
  );
  for (const [label, f] of videoOnly) {
    add(f, "video", label, String(f.mime_type).includes("webm") ? "webm" : "mp4", "Video only · no sound");
  }

  // 3) Audio-only streams.
  const audios = adaptive
    .filter((f: Fmt) => f.has_audio && !f.has_video && f.audio_track?.audio_is_default !== false)
    .sort((a: Fmt, b: Fmt) => bitrateOf(b) - bitrateOf(a));
  for (const f of audios) {
    const isWebm = String(f.mime_type).includes("webm");
    const kbps = Math.max(1, Math.round(bitrateOf(f) / 1000));
    add(
      f,
      "audio",
      `${kbps} kbps`,
      isWebm ? "webm" : "m4a",
      isWebm ? "Opus · high efficiency" : "AAC · plays everywhere",
    );
  }

  // Keep only qualities that really download (YouTube restricts some links per video),
  // and replace estimated sizes with the exact ones.
  await Promise.all(
    [...sources.entries()].map(async ([itag, s]) => {
      try {
        // One retry so a network blip doesn't drop a quality that actually works.
        const { total } = await probeDeep(s.url, YT_USER_AGENT).catch(() => probeDeep(s.url, YT_USER_AGENT));
        if (total) {
          s.size = total;
          s.option.size = total;
          s.option.sizeApprox = false;
        }
      } catch {
        sources.delete(itag);
      }
    }),
  );

  // YouTube often refuses to serve audio-only streams to servers. The 360p file always contains
  // an audio track, so offer that audio (extracted without re-encoding) as a fallback.
  if (![...sources.values()].some((s) => s.option.kind === "audio")) {
    const muxedSource = [...sources.values()].find((s) => s.option.kind === "video" && s.option.hasAudio);
    if (muxedSource) {
      const approx = duration ? Math.round((96_000 * duration) / 8) : null;
      const optionId = `a${muxedSource.option.id}`;
      sources.set(optionId, {
        url: muxedSource.url,
        size: approx,
        ext: "m4a",
        mime: "audio/mp4",
        transform: "extract-audio",
        option: {
          id: optionId,
          kind: "audio",
          label: "Standard quality",
          ext: "m4a",
          size: approx,
          sizeApprox: approx != null,
          hasAudio: true,
          note: "AAC · extracted from the video",
        },
      });
    }
  }

  for (const s of sources.values()) {
    s.option.src = s.url;
    if (s.transform) s.option.transform = s.transform;
  }

  const options = [...sources.values()].map((s) => s.option);
  if (options.length === 0) {
    throw new AppError(
      "YouTube isn't letting our server download this video (it may need sign-in or verification). Try a different video.",
      403,
      "yt_restricted",
    );
  }

  const thumbs: Array<{ url: string; width?: number }> = basic.thumbnail ?? [];
  const thumb =
    [...thumbs].sort((a, b) => (b.width ?? 0) - (a.width ?? 0)).find((t) => (t.width ?? 0) <= 800)?.url ??
    thumbs[0]?.url ??
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  const info: MediaInfo = {
    platform: "youtube",
    id,
    title: basic.title ?? "Untitled",
    author: basic.author ?? basic.channel?.name ?? "",
    duration,
    thumbnail: thumb,
    options,
    defaultKind: isMusic ? "audio" : "video",
    isMusic,
  };

  const value = { info, sources };
  cache.set(id, value);
  return value;
}
