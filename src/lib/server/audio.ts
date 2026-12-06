import { ALL_FORMATS, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, UrlSource } from "mediabunny";
import { TTLCache } from "./cache";
import { AppError } from "./errors";

/**
 * Pulls the audio track out of a remote MP4 and returns it as an M4A file.
 * The audio is copied as-is (no re-encoding), so no ffmpeg is needed.
 */
async function extract(url: string, headers: Record<string, string>): Promise<Uint8Array> {
  const input = new Input({
    source: new UrlSource(url, {
      requestInit: { headers },
      parallelism: 4,
      maxCacheSize: 32 * 1024 * 1024,
      getRetryDelay: (attempt) => (attempt < 3 ? 0.5 * (attempt + 1) : null),
    }),
    formats: ALL_FORMATS,
  });
  try {
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: "in-memory" }),
      target: new BufferTarget(),
    });
    const conversion = await Conversion.init({ input, output, video: { discard: true }, showWarnings: false });
    if (!conversion.isValid) {
      throw new AppError("This file has no audio track to extract.", 422, "no_audio");
    }
    await conversion.execute();
    const buffer = output.target.buffer;
    if (!buffer || buffer.byteLength === 0) {
      throw new AppError("This file has no audio track to extract.", 422, "no_audio");
    }
    return new Uint8Array(buffer);
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error("audio extraction failed", err);
    throw new AppError("Couldn't extract the audio. Please try again.", 502, "audio_failed");
  } finally {
    input.dispose();
  }
}

// The UI first "checks" a download and then requests it; keep the result briefly so the work isn't done twice.
const cache = new TTLCache<Promise<Uint8Array>>(2 * 60_000, 4);

export function getExtractedAudio(key: string, url: string, headers: Record<string, string> = {}) {
  let job = cache.get(key);
  if (!job) {
    job = extract(url, headers);
    cache.set(key, job);
    job.catch(() => cache.delete(key));
  }
  return job;
}
