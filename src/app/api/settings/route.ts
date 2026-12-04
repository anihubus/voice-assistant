import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { getUserSettings, updateUserSettings } from "@/lib/db";
import { getServiceStatus } from "@/lib/env";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const UpdateSettingsSchema = z.object({
  wakePhraseEnabled: z.boolean().optional(),
  autoSpeak: z.boolean().optional(),
  voiceLanguage: z.enum(["en-IN", "en-US"]).optional(),
  bossName: z.string().trim().min(1).max(40).optional(),
  timeZone: z.string().trim().min(2).max(80).optional(),
});

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "settings_get", 40, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const settings = await getUserSettings(auth.user.id);
  return NextResponse.json({ settings, serviceStatus: getServiceStatus() });
}

export async function PATCH(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "settings_patch", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = UpdateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings payload." }, { status: 400 });
  }

  const settings = await updateUserSettings(auth.user.id, parsed.data);
  return NextResponse.json({ settings });
}

