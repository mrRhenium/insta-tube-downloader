import { jsonError } from "@/lib/server/api";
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

    let source;
    let title: string;
    let userAgent: string | undefined;

    if (platform === "youtube") {
      if (!YT_ID.test(id)) throw new AppError("Invalid video id.", 400, "bad_id");
      const resolved = await resolveYouTube(id);
      source = resolved.sources.get(opt);
      title = resolved.info.title;
      userAgent = YT_USER_AGENT;
    } else if (platform === "instagram") {
      if (!IG_CODE.test(id)) throw new AppError("Invalid post id.", 400, "bad_id");
      const resolved = await resolveInstagram(id);
      source = resolved.sources.get(opt);
      title = resolved.info.title;
    } else {
      throw new AppError("Unknown platform.", 400, "bad_platform");
    }

    if (!source) {
      throw new AppError("That quality is no longer available. Fetch the link again.", 404, "bad_option");
    }
    const label = source.option.label;

    const { total } = await probe(source.url, userAgent);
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
