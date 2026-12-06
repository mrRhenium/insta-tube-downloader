import { AppError } from "@/lib/server/errors";

export const YT_USER_AGENT =
  "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";

const CHUNK_BYTES = 8 * 1024 * 1024;

export interface Probe {
  total: number | null;
}

/**
 * Cheap request (first byte only) that tells us the full file size and whether
 * the CDN accepts our request at all.
 */
export async function probe(url: string, userAgent?: string): Promise<Probe> {
  const res = await fetch(url, {
    headers: { range: "bytes=0-0", ...(userAgent ? { "user-agent": userAgent } : {}) },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  await res.body?.cancel().catch(() => {});

  if (res.status === 403 || res.status === 401) {
    throw new AppError(
      "The source refused the request (it may be blocking our server). Please try again in a moment.",
      502,
      "source_forbidden",
    );
  }
  if (res.status === 404 || res.status === 410) {
    throw new AppError("This file link has expired. Fetch the link again and retry.", 410, "expired");
  }
  if (!res.ok) {
    throw new AppError(`The source returned an error (${res.status}).`, 502, "source_error");
  }

  const range = res.headers.get("content-range");
  const match = range?.match(/\/(\d+)$/);
  if (match) return { total: Number(match[1]) };
  const len = Number(res.headers.get("content-length"));
  return { total: res.status === 200 && Number.isFinite(len) && len > 0 ? len : null };
}

/**
 * Like `probe`, but also requests single bytes from the middle and the very end.
 * Some YouTube links only serve the first ~1 MB and answer 403 for the rest;
 * this catches that before the user taps Download.
 */
export async function probeDeep(url: string, userAgent?: string): Promise<Probe> {
  const first = await probe(url, userAgent);
  const total = first.total;
  if (total && total > 1) {
    const points = total > 1_000_000 ? [Math.floor(total / 2), total - 1] : [total - 1];
    for (const n of points) {
      const res = await fetch(url, {
        headers: { range: `bytes=${n}-${n}`, ...(userAgent ? { "user-agent": userAgent } : {}) },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      await res.body?.cancel().catch(() => {});
      if (res.status !== 206 && res.status !== 200) {
        throw new AppError("This quality isn't downloadable from our server.", 502, "source_restricted");
      }
    }
  }
  return first;
}

async function fetchRange(url: string, start: number, end: number, userAgent?: string) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { range: `bytes=${start}-${end}`, ...(userAgent ? { "user-agent": userAgent } : {}) },
        cache: "no-store",
      });
      if (res.status === 206 || res.status === 200) return new Uint8Array(await res.arrayBuffer());
      lastError = new Error(`status ${res.status}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

/** Streams a remote file in ranged chunks (avoids CDN throttling and keeps memory flat). */
export function streamRanged(url: string, total: number, userAgent?: string): ReadableStream<Uint8Array> {
  let pos = 0;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (pos >= total) {
          controller.close();
          return;
        }
        try {
          const end = Math.min(pos + CHUNK_BYTES - 1, total - 1);
          const buf = await fetchRange(url, pos, end, userAgent);
          if (buf.length === 0) throw new Error("empty chunk");
          pos += buf.length;
          controller.enqueue(buf);
        } catch (err) {
          controller.error(err);
        }
      },
    },
    { highWaterMark: 0 },
  );
}

export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)
    .trim();
  return cleaned || "download";
}

export function contentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
