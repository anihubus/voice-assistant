import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { getUserSettings } from "@/lib/db";
import { createGoogleCalendarEvent, fetchCalendarOverview } from "@/lib/google";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const CreateEventSchema = z.object({
  confirmed: z.literal(true),
  summary: z.string().min(1).max(250),
  description: z.string().max(2000).optional(),
  location: z.string().max(300).optional(),
  startIso: z.string().min(10),
  endIso: z.string().min(10),
  timeZone: z.string().max(80).optional(),
});

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "calendar_get", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  if (!auth.user.googleConnected) {
    return NextResponse.json({
      connected: false,
      todayEvents: [],
      upcomingEvents: [],
      freeSlots: [],
      canCreateEvents: false,
    });
  }

  try {
    const settings = await getUserSettings(auth.user.id);
    const tz = req.nextUrl.searchParams.get("timeZone") || settings.timeZone || "Asia/Kolkata";
    const data = await fetchCalendarOverview(auth.user.id, tz);
    return NextResponse.json({ connected: true, ...data });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to fetch Calendar.";
    if (msg === "GOOGLE_NOT_CONNECTED" || msg === "GOOGLE_REAUTH_REQUIRED") {
      return NextResponse.json({
        connected: false,
        reauthRequired: true,
        todayEvents: [],
        upcomingEvents: [],
        freeSlots: [],
        canCreateEvents: false,
      });
    }
    return NextResponse.json({ connected: true, error: msg }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "calendar_post", 15, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  if (!auth.user.googleConnected) {
    return NextResponse.json(
      { error: "Google Calendar is not connected." },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = CreateEventSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Explicit confirmation and valid event timestamps are required.",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  try {
    const settings = await getUserSettings(auth.user.id);
    const created = await createGoogleCalendarEvent(auth.user.id, {
      ...parsed.data,
      timeZone: parsed.data.timeZone || settings.timeZone || "Asia/Kolkata",
    });
    return NextResponse.json({ created });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create event.";
    if (msg === "CALENDAR_WRITE_SCOPE_REQUIRED") {
      return NextResponse.json(
        {
          error: "Calendar write permission has not been granted yet.",
          code: "CALENDAR_WRITE_SCOPE_REQUIRED",
        },
        { status: 403 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

