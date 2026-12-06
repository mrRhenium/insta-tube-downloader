import { TTLCache } from "@/lib/server/cache";
import { AppError } from "@/lib/server/errors";
import type { DownloadOption, MediaInfo } from "@/types";

/**
 * Client for the "Auto Download All In One" API on RapidAPI.
 *
 *   GET  /youtube/info?url=…     list of qualities + sizes           (2 credits)
 *   POST /youtube/download       { url, format } -> signed file link (15 credits)
 *   GET  /fetch?url=…            Instagram media links               (about 2 credits)
 *
 * Only the small JSON replies go through RapidAPI. The files themselves come from the links in
 * those replies, so they don't count against RapidAPI's bandwidth allowance.
 */

const DEFAULT_HOST = "instagram-tiktok-youtube-downloader.p.rapidapi.com";

/** Cleans a pasted host: no quotes, spaces, "https://" or trailing slash. */
function cleanHost(value: string | undefined): string {
  return (value ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .trim();
}

const CONFIGURED_HOST = cleanHost(process.env.RAPIDAPI_HOST);
let HOST = CONFIGURED_HOST || DEFAULT_HOST;
const MAX_REPLY_BYTES = 1024 * 1024; // refuse anything bigger, so a file can never stream through RapidAPI
const LOW_CREDITS = 20;

/** Keys are tried in this order: RAPIDAPI_KEY first, then RAPIDAPI_KEY_2. */
function apiKeys(): string[] {
  return [process.env.RAPIDAPI_KEY, process.env.RAPIDAPI_KEY_2].map((k) => k?.trim() ?? "").filter(Boolean);
}

export const rapidApiEnabled = () => apiKeys().length > 0;

/** Non-secret setup summary, for the /api/health check. */
export function apiStatus() {
  return {
    keysConfigured: apiKeys().length,
    hostConfigured: Boolean(CONFIGURED_HOST),
    host: HOST,
    defaultHost: DEFAULT_HOST,
  };
}

/** One cheap test call per configured key. Reports what each key got, never the key. */
export async function rapidApiProbe() {
  const results: Array<{ key: number; status?: number; detail?: string; credits?: string | null; error?: string }> = [];
  const keys = apiKeys();
  for (let i = 0; i < keys.length; i++) {
    try {
      const res = await fetch(`https://${HOST}/youtube/info?url=${encodeURIComponent(watchUrl("jNQXAC9IVRw"))}`, {
        headers: { "x-rapidapi-key": keys[i], "x-rapidapi-host": HOST },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
      const text = (await res.text()).slice(0, 4000);
      let detail = "";
      try {
        const j = JSON.parse(text);
        detail = j?.ok ? "ok" : String(j?.detail ?? j?.message ?? "").slice(0, 120);
      } catch {
        detail = "non-JSON reply";
      }
      results.push({ key: i + 1, status: res.status, detail, credits: res.headers.get("x-ratelimit-credits-remaining") });
    } catch (e) {
      results.push({ key: i + 1, error: e instanceof Error ? e.name : "failed" });
    }
  }
  return results;
}

/** The API can't be used right now (quota used up, bad key, network). Callers fall back to other methods. */
export class ApiUnavailable extends Error {
  /** How long to leave this key alone before trying it again. */
  cooldownMs: number;
  /** The API said it can't find the video. That can be true, or the API's own fetch of YouTube failed. */
  notFound: boolean;
  constructor(message: string, cooldownMs = 60_000, notFound = false) {
    super(message);
    this.cooldownMs = cooldownMs;
    this.notFound = notFound;
  }
}

// Keys that just failed are skipped for a while, so a used-up key doesn't slow down every request.
// (Per serverless instance, best effort.)
const cooldownUntil = new Map<number, number>();

/* eslint-disable @typescript-eslint/no-explicit-any */

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_REPLY_BYTES) {
      await reader.cancel().catch(() => {});
      throw new ApiUnavailable("API reply was unexpectedly large");
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

async function callWithKey(
  key: string,
  keyNumber: number,
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number },
): Promise<{ status: number; data: any }> {
  let res: Response;
  try {
    res = await fetch(`https://${HOST}${path}`, {
      method: init.method ?? "GET",
      headers: {
        "x-rapidapi-key": key,
        "x-rapidapi-host": HOST,
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? 30_000),
    });
  } catch {
    throw new ApiUnavailable("Could not reach the API", 60_000);
  }

  const header = res.headers.get("x-ratelimit-credits-remaining");
  const remaining = header == null ? NaN : Number(header);
  if (Number.isFinite(remaining) && remaining < LOW_CREDITS * 5) {
    console.warn(`[rapidapi] key #${keyNumber}: only ${remaining} credits left this month`);
  }

  // Quota used up, wrong key, not subscribed, or the API itself is failing.
  if (res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500) {
    const snippet = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
    const limitHeaders = [...res.headers.entries()]
      .filter(([k]) => /^(x-ratelimit|retry-after)/i.test(k))
      .map(([k, v]) => `${k}=${v}`)
      .join(" ");
    console.error(
      `[rapidapi] key #${keyNumber}: ${path.split("?")[0]} -> ${res.status} | ${snippet || "(empty)"} | ${limitHeaders || "no limit headers"}`,
    );
    const cooldown = res.status >= 500 ? 60_000 : res.status === 429 ? 60_000 : 15 * 60_000;
    throw new ApiUnavailable(`API answered ${res.status}`, cooldown);
  }

  const text = await readCapped(res);
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* not JSON */
  }

  // RapidAPI's gateway says this when the host name isn't a real API (a typo in RAPIDAPI_HOST).
  // Switch to the built-in host and repeat the call once.
  if (res.status === 404 && /API doesn't exist/i.test(String(data?.message ?? "")) && HOST !== DEFAULT_HOST) {
    console.error(`[rapidapi] host "${HOST}" is not a valid API, switching to the default host`);
    HOST = DEFAULT_HOST;
    return callWithKey(key, keyNumber, path, init);
  }
  return { status: res.status, data };
}

/** Tries each configured key in turn. Throws ApiUnavailable only when none of them can answer. */
async function call(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {},
): Promise<{ status: number; data: any }> {
  const keys = apiKeys();
  if (keys.length === 0) throw new ApiUnavailable("No RapidAPI key is set");

  const now = Date.now();
  const order = keys.map((key, index) => ({ key, index })).filter(({ index }) => (cooldownUntil.get(index) ?? 0) <= now);
  // If every key is cooling down, still try them all rather than giving up without asking.
  const attempts = order.length > 0 ? order : keys.map((key, index) => ({ key, index }));

  let lastError: ApiUnavailable | null = null;
  for (const { key, index } of attempts) {
    try {
      const result = await callWithKey(key, index + 1, path, init);
      cooldownUntil.delete(index);
      return result;
    } catch (err) {
      if (!(err instanceof ApiUnavailable)) throw err;
      cooldownUntil.set(index, Date.now() + err.cooldownMs);
      lastError = err;
    }
  }
  throw lastError ?? new ApiUnavailable("RapidAPI is unavailable");
}

/* ------------------------------- YouTube ------------------------------- */

const infoCache = new TTLCache<MediaInfo>(10 * 60_000, 100);
const downloadCache = new TTLCache<string>(5 * 60_000, 200);

const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
const heightOf = (label: string) => parseInt(label, 10) || 0;

export async function rapidYouTubeInfo(id: string, isMusic = false): Promise<MediaInfo> {
  const withMusic = (info: MediaInfo): MediaInfo => ({ ...info, isMusic, defaultKind: isMusic ? "audio" : "video" });

  const hit = infoCache.get(id);
  if (hit) return withMusic(hit);

  // "fetch.error" is what the API says both for a video that doesn't exist and when its own
  // request to YouTube fails. So retry once, and if it still fails let the caller try another way
  // before telling the visitor the video is gone.
  let data: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 700));
    const res = await call(`/youtube/info?url=${encodeURIComponent(watchUrl(id))}`);
    if (res.status < 400 && res.data?.ok) {
      data = res.data;
      break;
    }
    console.warn(
      `[rapidapi] info ${id}: attempt ${attempt + 1} -> ${res.status} ${JSON.stringify(res.data ?? null).slice(0, 160)}`,
    );
  }
  if (!data) throw new ApiUnavailable("The API couldn't fetch this video", 0, true);

  const seen = new Set<string>();
  const videos: DownloadOption[] = [];
  let audio: DownloadOption | null = null;

  for (const f of Array.isArray(data.formats) ? data.formats : []) {
    const format = String(f?.format ?? "");
    if (!/^\w{1,12}$/.test(format) || seen.has(format)) continue;
    seen.add(format);
    const size = Number(f.filesize) > 0 ? Number(f.filesize) : null;
    if (f.type === "audio") {
      audio = {
        id: `r_${format}`,
        kind: "audio",
        label: "256 kbps",
        ext: "mp3",
        size,
        hasAudio: true,
        note: "MP3 · best quality",
      };
    } else if (f.type === "video") {
      videos.push({
        id: `r_${format}`,
        kind: "video",
        label: format,
        ext: "mp4",
        size,
        hasAudio: true,
        note: "Video + sound · MP4",
      });
    }
  }

  videos.sort((a, b) => heightOf(b.label) - heightOf(a.label));
  const options = audio ? [...videos, audio] : videos;
  if (options.length === 0) {
    throw new AppError("No downloadable formats were found for this video.", 404, "yt_no_formats");
  }

  const thumb: string | null = data.thumbnails?.max ?? data.thumbnail ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  const info: MediaInfo = {
    platform: "youtube",
    id,
    title: String(data.title ?? "Untitled"),
    author: String(data.author ?? ""),
    duration: Number(data.duration) > 0 ? Number(data.duration) : null,
    thumbnail: thumb,
    options,
    defaultKind: "video",
  };
  infoCache.set(id, info);
  return withMusic(info);
}

/** Asks the API to prepare one quality and returns the signed file link (15 credits, cached briefly). */
export async function rapidYouTubeDownload(id: string, format: string): Promise<string> {
  if (!/^\w{1,12}$/.test(format)) throw new AppError("Invalid format.", 400, "bad_option");

  const cacheKey = `${id}:${format}`;
  const hit = downloadCache.get(cacheKey);
  if (hit) return hit;

  let result;
  try {
    result = await call("/youtube/download", {
      method: "POST",
      body: { url: watchUrl(id), format },
      timeoutMs: 90_000,
    });
  } catch {
    throw new AppError(
      "The download service is busy or out of monthly quota. Please try again later.",
      503,
      "api_unavailable",
    );
  }

  const link: unknown = result.data?.download_url;
  if (result.status >= 400 || !result.data?.ok || typeof link !== "string") {
    throw new AppError("Couldn't prepare this quality. Try another one.", 502, "api_failed");
  }
  try {
    const url = new URL(link);
    if (url.protocol !== "https:" || !url.hostname.endsWith(".fastsaver.io")) throw new Error("host");
  } catch {
    throw new AppError("The download service returned an unexpected link.", 502, "api_failed");
  }

  downloadCache.set(cacheKey, link);
  return link;
}

/* ------------------------------ Instagram ------------------------------ */

export interface ApiInstagramMedia {
  title: string;
  author: string;
  duration: number | null;
  thumbnail: string | null;
  items: Array<{ id: string; kind: "video" | "image"; label: string; url: string }>;
}

export async function rapidInstagram(code: string): Promise<ApiInstagramMedia> {
  const { status, data } = await call(
    `/fetch?url=${encodeURIComponent(`https://www.instagram.com/p/${code}/`)}`,
  );
  if (status >= 400 || !data?.ok) {
    throw new AppError("This post is private, deleted or unavailable.", 404, "ig_private");
  }

  const kindOf = (t: unknown): "video" | "image" => (String(t).toLowerCase() === "video" ? "video" : "image");
  const items: ApiInstagramMedia["items"] = [];

  if (Array.isArray(data.items) && data.items.length > 0) {
    data.items.forEach((it: any, i: number) => {
      const url = it?.download_url ?? it?.url;
      if (typeof url !== "string") return;
      const kind = kindOf(it.type);
      items.push({ id: `item-${i}`, kind, label: `${kind === "video" ? "Video" : "Photo"} ${i + 1}`, url });
    });
  } else if (typeof data.download_url === "string") {
    const kind = kindOf(data.type);
    items.push({ id: kind === "video" ? "video" : "image", kind, label: kind === "video" ? "Original quality" : "Photo", url: data.download_url });
    if (kind === "video" && typeof data.thumbnail_url === "string") {
      items.push({ id: "image", kind: "image", label: "Cover image", url: data.thumbnail_url });
    }
  }

  if (items.length === 0) throw new AppError("No downloadable media was found in this post.", 404, "ig_no_media");

  const caption = typeof data.caption === "string" ? data.caption : "";
  return {
    title:
      caption.split("\n")[0].trim().slice(0, 110) ||
      (items.some((i) => i.kind === "video") ? "Instagram Reel" : "Instagram post"),
    author: typeof data.author === "string" ? data.author : "",
    duration: Number(data.duration) > 0 ? Number(data.duration) : null,
    thumbnail: typeof data.thumbnail_url === "string" ? data.thumbnail_url : null,
    items,
  };
}
