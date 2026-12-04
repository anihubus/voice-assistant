import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import {
  appendChatMessage,
  clearChatMessages,
  getUserSettings,
  listChatMessages,
  listMemories,
} from "@/lib/db";
import { generateSallyChatResponse } from "@/lib/gemini";
import { fetchCalendarOverview, fetchYouTubeDashboardData } from "@/lib/google";
import { reconcileAndSaveMemories, selectRelevantMemories } from "@/lib/memory";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const ChatPostSchema = z.object({
  message: z.string().trim().min(1).max(4000),
  timeZone: z.string().max(80).optional(),
});

const CALENDAR_INTENT_RE =
  /\b(calendar|meeting|meetings|schedule|event|events|appointment|remind|reminder|free slot|free time|busy|tomorrow|today|kal|aaj)\b/i;

const YOUTUBE_INTENT_RE =
  /\b(youtube|channel|subscriber|subscribers|subs|video|videos|views|comment|comments|upload|title|idea|ideas)\b/i;

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "chat_get", 60, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const messages = await listChatMessages(auth.user.id, 60);
  return NextResponse.json({ messages });
}

export async function DELETE(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "chat_delete", 20, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  await clearChatMessages(auth.user.id);
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "chat_post", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = ChatPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid chat message.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const userText = parsed.data.message;

  try {
    const [allMemories, history, settings] = await Promise.all([
      listMemories(auth.user.id),
      listChatMessages(auth.user.id, 20),
      getUserSettings(auth.user.id),
    ]);

    const timeZone = parsed.data.timeZone || settings.timeZone || "Asia/Kolkata";
    const relevantMemories = selectRelevantMemories(allMemories, userText, 18);

    let calendarContext:
      | {
          connected: boolean;
          todayEvents: Awaited<ReturnType<typeof fetchCalendarOverview>>["todayEvents"];
          upcomingEvents: Awaited<ReturnType<typeof fetchCalendarOverview>>["upcomingEvents"];
          freeSlots: Awaited<ReturnType<typeof fetchCalendarOverview>>["freeSlots"];
        }
      | undefined;

    let youtubeContext:
      | {
          connected: boolean;
          channel: Awaited<ReturnType<typeof fetchYouTubeDashboardData>>["channel"];
          recentVideos: Awaited<ReturnType<typeof fetchYouTubeDashboardData>>["videos"];
          recentComments: Awaited<ReturnType<typeof fetchYouTubeDashboardData>>["comments"];
        }
      | undefined;

    if (auth.user.googleConnected) {
      const tasks: Promise<void>[] = [];

      if (CALENDAR_INTENT_RE.test(userText)) {
        tasks.push(
          fetchCalendarOverview(auth.user.id, timeZone)
            .then((cal) => {
              calendarContext = {
                connected: true,
                todayEvents: cal.todayEvents,
                upcomingEvents: cal.upcomingEvents,
                freeSlots: cal.freeSlots,
              };
            })
            .catch(() => {
              calendarContext = {
                connected: false,
                todayEvents: [],
                upcomingEvents: [],
                freeSlots: [],
              };
            })
        );
      }

      if (YOUTUBE_INTENT_RE.test(userText)) {
        tasks.push(
          fetchYouTubeDashboardData(auth.user.id)
            .then((yt) => {
              youtubeContext = {
                connected: true,
                channel: yt.channel,
                recentVideos: yt.videos,
                recentComments: yt.comments,
              };
            })
            .catch(() => {
              youtubeContext = {
                connected: false,
                channel: null,
                recentVideos: [],
                recentComments: [],
              };
            })
        );
      }

      if (tasks.length > 0) {
        await Promise.all(tasks);
      }
    }

    const aiResult = await generateSallyChatResponse({
      userMessage: userText,
      history,
      memories: relevantMemories,
      bossName: settings.bossName,
      timeZone,
      currentIsoTime: new Date().toISOString(),
      calendarContext,
      youtubeContext,
    });

    const savedMemories = await reconcileAndSaveMemories(
      auth.user.id,
      aiResult.memoryCandidates,
      "auto"
    );

    const userMessage = await appendChatMessage(auth.user.id, {
      role: "user",
      content: userText,
    });

    const assistantMessage = await appendChatMessage(auth.user.id, {
      role: "assistant",
      content: aiResult.reply,
      meta: {
        language: aiResult.language,
        memoriesSaved: savedMemories.map((m) => m.content),
        calendarDraft: aiResult.calendarDraft,
      },
    });

    return NextResponse.json({
      userMessage,
      assistantMessage,
      memoriesSaved: savedMemories,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "SALLY brain encountered an error.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

