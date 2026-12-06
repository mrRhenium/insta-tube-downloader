import { jsonError } from "@/lib/server/api";
import { AppError } from "@/lib/server/errors";
import { resolveInstagram } from "@/lib/server/instagram";
import { ApiUnavailable, rapidApiEnabled, rapidYouTubeInfo } from "@/lib/server/rapidapi";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import type { Platform } from "@/types";
import { parseInstagram, parseYouTube } from "@/lib/utils/validators";
import { resolveYouTube } from "@/lib/server/youtube";

export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    if (!rateLimit(`info:${clientIp(req)}`, 30)) {
      throw new AppError("Too many requests. Please wait a minute and try again.", 429, "rate_limited");
    }
    const { searchParams } = new URL(req.url);
    const platform = searchParams.get("platform") as Platform | null;
    const link = searchParams.get("url") ?? "";
    if (platform !== "youtube" && platform !== "instagram") {
      throw new AppError("Unknown platform.", 400, "bad_platform");
    }

    if (platform === "youtube") {
      const parsed = parseYouTube(link);
      if (!parsed) {
        throw new AppError(
          "That doesn't look like a YouTube or YouTube Music video link.",
          400,
          "bad_link",
        );
      }

      // Preferred: the RapidAPI service (all qualities, MP3). If it is unavailable or out of
      // credits, fall back to reading YouTube directly (fewer qualities, may be blocked).
      let apiSaidNotFound = false;
      if (rapidApiEnabled()) {
        try {
          const info = await rapidYouTubeInfo(parsed.id, parsed.isMusic);
          return Response.json(info, { headers: { "cache-control": "no-store" } });
        } catch (err) {
          if (err instanceof AppError) throw err;
          apiSaidNotFound = err instanceof ApiUnavailable && err.notFound;
          console.error(
            `RapidAPI info failed (${apiSaidNotFound ? "not found" : "unavailable"}), falling back to direct extraction`,
          );
        }
      }

      try {
        const { info } = await resolveYouTube(parsed.id, parsed.isMusic);
        return Response.json(info, { headers: { "cache-control": "no-store" } });
      } catch (err) {
        // The API and the direct method both failed. If the API said "not found", that is the
        // clearest message for the visitor (the direct method mostly reports bot-checks).
        if (apiSaidNotFound) {
          throw new AppError(
            "Couldn't find this video. It may be private, deleted, age-restricted or unavailable.",
            404,
            "yt_unavailable",
          );
        }
        throw err;
      }
    }

    const parsed = parseInstagram(link);
    if (!parsed) {
      throw new AppError("That doesn't look like an Instagram reel or post link.", 400, "bad_link");
    }
    const { info } = await resolveInstagram(parsed.id);
    return Response.json(info, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    return jsonError(err);
  }
}
