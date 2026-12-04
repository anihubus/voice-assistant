import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { getUserSettings, listMeetings, saveMeetingRecord } from "@/lib/db";
import { generateMeetingSummary } from "@/lib/gemini";
import { reconcileAndSaveMemories } from "@/lib/memory";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const MeetingActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("summarize"),
    title: z.string().trim().max(200).optional(),
    transcript: z.string().trim().min(10).max(50000),
  }),
  z.object({
    action: z.literal("save_memories"),
    items: z.array(z.string().trim().min(5).max(350)).min(1).max(20),
  }),
]);

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "meetings_get", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const meetings = await listMeetings(auth.user.id);
  return NextResponse.json({ meetings });
}

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "meetings_post", 15, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = MeetingActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid meeting request.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.action === "save_memories") {
      const saved = await reconcileAndSaveMemories(
        auth.user.id,
        parsed.data.items.map((item) => ({
          content: item,
          category: "projects" as const,
          importance: 4,
        })),
        "meeting"
      );
      return NextResponse.json({ savedCount: saved.length, saved });
    }

    const settings = await getUserSettings(auth.user.id);
    const summaryData = await generateMeetingSummary({
      title: parsed.data.title || "SALLY Meeting Capture",
      transcript: parsed.data.transcript,
      bossName: settings.bossName,
    });

    const record = await saveMeetingRecord(auth.user.id, {
      ...summaryData,
      savedToMemory: false,
    });

    return NextResponse.json({ meeting: record });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Meeting analysis failed.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

