import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { getUserSettings } from "@/lib/db";
import { generateYouTubeAssistantAction } from "@/lib/gemini";
import { fetchYouTubeDashboardData } from "@/lib/google";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const YouTubeActionSchema = z.object({
  action: z.enum(["ideas", "titles", "reply_draft"]),
  commentText: z.string().max(1500).optional(),
  commentAuthor: z.string().max(160).optional(),
  topicHint: z.string().max(400).optional(),
});

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "youtube_get", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  if (!auth.user.googleConnected) {
    return NextResponse.json(
      { connected: false, error: "Google account not connected." },
      { status: 200 }
    );
  }

  try {
    const data = await fetchYouTubeDashboardData(auth.user.id);
    return NextResponse.json({ connected: true, ...data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to load YouTube data.";
    if (msg === "GOOGLE_NOT_CONNECTED" || msg === "GOOGLE_REAUTH_REQUIRED") {
      return NextResponse.json(
        { connected: false, reauthRequired: true, error: "Please reconnect Google to access YouTube." },
        { status: 200 }
      );
    }
    return NextResponse.json({ connected: true, error: msg }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "youtube_post", 20, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  if (!auth.user.googleConnected) {
    return NextResponse.json(
      { error: "Connect Google first so SALLY can analyze your YouTube channel." },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = YouTubeActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const [ytData, settings] = await Promise.all([
      fetchYouTubeDashboardData(auth.user.id),
      getUserSettings(auth.user.id),
    ]);

    const generated = await generateYouTubeAssistantAction({
      action: parsed.data.action,
      channel: ytData.channel,
      videos: ytData.videos,
      commentText: parsed.data.commentText,
      commentAuthor: parsed.data.commentAuthor,
      topicHint: parsed.data.topicHint,
      bossName: settings.bossName,
    });

    return NextResponse.json({
      ...generated,
      publishBlockedNotice:
        "Draft only — SALLY never publishes to YouTube without your explicit manual action.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "YouTube AI assist failed.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

