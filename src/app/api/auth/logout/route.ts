import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, getAuthenticatedProfile } from "@/lib/auth";
import { deleteGoogleTokens } from "@/lib/db";
import { revokeGoogleAccessToken } from "@/lib/google";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "auth_logout", 20, 60_000);
  if (rateErr) return rateErr;

  const user = await getAuthenticatedProfile(req);
  const disconnectOnly = req.nextUrl.searchParams.get("disconnectGoogle") === "true";

  if (user && user.googleConnected) {
    await revokeGoogleAccessToken(user.id);
    await deleteGoogleTokens(user.id);
  }

  if (disconnectOnly) {
    return NextResponse.json({ ok: true, googleConnected: false });
  }

  const res = NextResponse.json({ ok: true, loggedOut: true });
  clearSessionCookie(res);
  return res;
}

