import { NextRequest } from "next/server";
import { handleFeedRequest, FEED_RATE_LIMIT, FEED_RATE_WINDOW_MS } from "@/lib/calendar-feed";
import { findHouseholdByFeedHash, loadFeedEntries } from "@/lib/calendar-feed-db";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSiteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

// GET /ics/{token}.ics: a household's meal plan as a subscribable calendar.
// No session: calendar clients can't send one, so the token in the URL is the
// credential. Never log the request URL here.
export async function GET(request: NextRequest, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const res = await handleFeedRequest(file, request.headers.get("if-none-match"), {
    findHousehold: findHouseholdByFeedHash,
    loadEntries: loadFeedEntries,
    rateLimit: (key) => checkRateLimit(key, FEED_RATE_LIMIT, FEED_RATE_WINDOW_MS),
    now: new Date(),
    siteUrl: getSiteUrl(),
  });
  return new Response(res.body, { status: res.status, headers: res.headers });
}
