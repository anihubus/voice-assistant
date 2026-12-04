import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getUserSettings, listWatchlist } from "@/lib/db";
import { generateMarketBriefWithGrounding } from "@/lib/gemini";
import { fetchCalendarOverview, fetchYouTubeDashboardData } from "@/lib/google";
import { enforceRateLimit } from "@/lib/security";
import type { MorningBriefData } from "@/types/sally";

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "morning_brief_get", 12, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const [settings, watchlist] = await Promise.all([
    getUserSettings(auth.user.id),
    listWatchlist(auth.user.id),
  ]);

  const timeZone =
    req.nextUrl.searchParams.get("timeZone") || settings.timeZone || "Asia/Kolkata";

  const calendarPromise = auth.user.googleConnected
    ? fetchCalendarOverview(auth.user.id, timeZone)
        .then((c) => ({
          connected: true,
          events: [...c.todayEvents, ...c.upcomingEvents.slice(0, 4)],
        }))
        .catch((err: unknown) => ({
          connected: false,
          events: [],
          error: err instanceof Error ? err.message : "Calendar unavailable",
        }))
    : Promise.resolve({
        connected: false,
        events: [],
        error: "Connect Google to include your Calendar agenda.",
      });

  const youtubePromise = auth.user.googleConnected
    ? fetchYouTubeDashboardData(auth.user.id)
        .then((y) => ({
          connected: true,
          channel: y.channel,
          recentVideos: y.videos.slice(0, 3),
        }))
        .catch((err: unknown) => ({
          connected: false,
          channel: null,
          recentVideos: [],
          error: err instanceof Error ? err.message : "YouTube unavailable",
        }))
    : Promise.resolve({
        connected: false,
        channel: null,
        recentVideos: [],
        error: "Connect Google to include YouTube analytics.",
      });

  const marketPromise = generateMarketBriefWithGrounding({
    watchlist,
    bossName: settings.bossName,
    timeZone,
  }).catch((err: unknown) => ({
    summary: "Market briefing could not be fetched at this moment.",
    highlights: [],
    watchlistUpdates: [],
    sources: [],
    unavailableNotice:
      err instanceof Error ? err.message : "Gemini market grounding unavailable.",
  }));

  const [calendar, youtube, market] = await Promise.all([
    calendarPromise,
    youtubePromise,
    marketPromise,
  ]);

  const payload: MorningBriefData = {
    generatedAt: new Date().toISOString(),
    calendar,
    youtube,
    market: {
      ...market,
      disclaimer: "General info, not investment advice",
    },
  };

  return NextResponse.json(payload);
}

