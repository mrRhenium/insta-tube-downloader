import { jsonError } from "@/lib/server/api";
import { isAllowedMediaUrl } from "@/lib/server/media-hosts";
import { rapidYouTubeDownload } from "@/lib/server/rapidapi";
import { AppError } from "@/lib/server/errors";
import { resolveInstagram } from "@/lib/server/instagram";
import { getExtractedAudio } from "@/lib/server/audio";
import { MAX_DOWNLOAD_BYTES } from "@/constants/limits";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { contentDisposition, probe, safeFileName, streamRanged, YT_USER_AGENT } from "@/lib/server/stream";
import { resolveYouTube } from "@/lib/server/youtube";

export const maxDuration = 300;

const YT_ID = /^[\w-]{11}$/;
const IG_CODE = /^[\w-]{5,30}$/;
const OPT = /^[\w-]{1,20}$/;

interface Picked {
  source: {
    url: string;
    size: number | null;
    ext: string;
    mime: string;
    transform?: "extract-audio";
    option: { label: string };
  };
  title: string;
}

const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  m4a: "audio/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  jpg: "image/jpeg",
};

/** The page passes back the direct media link it already found, so we don't ask the platform twice. */
function readDirectParams(params: URLSearchParams): Picked | null {
  const src = params.get("src");
  const ext = (params.get("ext") ?? "").toLowerCase();
  if (!src || !isAllowedMediaUrl(src) || !MIME_BY_EXT[ext]) return null;
  const transform = params.get("tf") === "audio" ? "extract-audio" : undefined;
  return {
    source: {
      url: src,
      size: null,
      ext,
      mime: MIME_BY_EXT[ext],
      transform,
      option: { label: (params.get("label") ?? "Download").slice(0, 40) },
    },
    title: (params.get("title") ?? "download").slice(0, 200),
  };
}

function mb(bytes: number) {
  return `${Math.round(bytes / 1024 / 1024)} MB`;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const platform = searchParams.get("platform");
    const id = searchParams.get("id") ?? "";
    const opt = searchParams.get("opt") ?? "";
    const checkOnly = searchParams.get("check") === "1";

    if (!rateLimit(`dl:${clientIp(req)}`, checkOnly ? 60 : 30)) {
      throw new AppError("Too many downloads. Please wait a minute and try again.", 429, "rate_limited");
    }
    if (!OPT.test(opt)) throw new AppError("Invalid format.", 400, "bad_option");


    // Options from the RapidAPI service ("r_…"): ask it for one signed file link and let the browser
    // download straight from that link (nothing is streamed through this server).
    if (platform === "youtube" && opt.startsWith("r_")) {
      if (!YT_ID.test(id)) throw new AppError("Invalid video id.", 400, "bad_id");
      // Each of these costs API credits, so keep a tight per-visitor limit.
      if (!rateLimit(`api-dl:${clientIp(req)}`, 10, 60 * 60_000)) {
        throw new AppError("You've reached the hourly download limit. Please try again later.", 429, "rate_limited");
      }
      const downloadUrl = await rapidYouTubeDownload(id, opt.slice(2));
      if (checkOnly) {
        return Response.json({ ok: true, downloadUrl }, { headers: { "cache-control": "no-store" } });
      }
      return Response.redirect(downloadUrl, 302);
    }

    const direct = readDirectParams(searchParams);
    const userAgent: string | undefined = platform === "youtube" ? YT_USER_AGENT : undefined;

    if (platform === "youtube") {
      if (!YT_ID.test(id)) throw new AppError("Invalid video id.", 400, "bad_id");
    } else if (platform === "instagram") {
      if (!IG_CODE.test(id)) throw new AppError("Invalid post id.", 400, "bad_id");
    } else {
      throw new AppError("Unknown platform.", 400, "bad_platform");
    }

    // Looks the file up again from scratch (used when no direct link was sent, or it stopped working).
    const resolveAgain = async (): Promise<Picked> => {
      if (platform === "youtube") {
        const resolved = await resolveYouTube(id);
        const found = resolved.sources.get(opt);
        if (!found) throw new AppError("That quality is no longer available. Fetch the link again.", 404, "bad_option");
        return { source: found, title: resolved.info.title };
      }
      const resolved = await resolveInstagram(id);
      const found = resolved.sources.get(opt);
      if (!found) throw new AppError("That quality is no longer available. Fetch the link again.", 404, "bad_option");
      return { source: found, title: resolved.info.title };
    };

    let picked: Picked;
    let probed;
    if (direct) {
      picked = direct;
      try {
        probed = await probe(picked.source.url, userAgent);
      } catch {
        // The direct link may have expired or be tied to another server; look it up again once.
        picked = await resolveAgain();
        probed = await probe(picked.source.url, userAgent);
      }
    } else {
      picked = await resolveAgain();
      probed = await probe(picked.source.url, userAgent);
    }

    const { source, title } = picked;
    const label = source.option.label;
    const { total } = probed;
    const size = total ?? source.size;

    if (size != null && size > MAX_DOWNLOAD_BYTES) {
      throw new AppError(
        `This file is about ${mb(size)}, which is over our ${mb(MAX_DOWNLOAD_BYTES)} limit. Please pick a lower quality.`,
        413,
        "too_large",
      );
    }

    if (source.transform === "extract-audio") {
      const headers: Record<string, string> = userAgent ? { "user-agent": userAgent } : {};
      const audio = await getExtractedAudio(`${platform}:${id}:${opt}`, source.url, headers);
      if (checkOnly) {
        return Response.json({ ok: true, size: audio.byteLength }, { headers: { "cache-control": "no-store" } });
      }
      return new Response(audio as BodyInit, {
        headers: {
          "content-type": source.mime,
          "content-length": String(audio.byteLength),
          "content-disposition": contentDisposition(`${safeFileName(title)} (Audio).${source.ext}`),
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    }

    if (checkOnly) {
      return Response.json({ ok: true, size }, { headers: { "cache-control": "no-store" } });
    }

    const fileName = `${safeFileName(title)} (${safeFileName(label)}).${source.ext}`;
    const headers: Record<string, string> = {
      "content-type": source.mime || "application/octet-stream",
      "content-disposition": contentDisposition(fileName),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    };

    if (total != null) {
      headers["content-length"] = String(total);
      return new Response(streamRanged(source.url, total, userAgent), { headers });
    }

    // Unknown size: plain pass-through (small files only, e.g. images).
    const upstream = await fetch(source.url, {
      headers: userAgent ? { "user-agent": userAgent } : undefined,
      cache: "no-store",
    });
    if (!upstream.ok || !upstream.body) {
      throw new AppError("The source didn't return the file. Please try again.", 502, "source_error");
    }
    return new Response(upstream.body, { headers });
  } catch (err) {
    return jsonError(err);
  }
}
