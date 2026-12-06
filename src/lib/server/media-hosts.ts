/**
 * Only media CDNs may be fetched through /api/download when the client passes a direct link.
 * This keeps the endpoint from being used as an open proxy.
 */
const ALLOWED_SUFFIXES = [".googlevideo.com", ".fbcdn.net", ".cdninstagram.com"];

export function isAllowedMediaUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    const host = url.hostname.toLowerCase();
    return ALLOWED_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}
