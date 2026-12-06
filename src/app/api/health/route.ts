import { apiStatus, rapidApiProbe } from "@/lib/server/rapidapi";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const maxDuration = 30;

/**
 * Setup check. Never shows a key: only how many are set, and (with ?probe=1) what the API
 * answered to one cheap test call (2 credits, limited to a few per hour per visitor).
 */
export async function GET(req: Request) {
  const body: Record<string, unknown> = { ...apiStatus() };
  if (new URL(req.url).searchParams.get("probe") === "1") {
    if (!rateLimit(`health:${clientIp(req)}`, 3, 60 * 60_000)) {
      body.probe = "rate_limited";
    } else {
      body.probe = await rapidApiProbe();
    }
  }
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
