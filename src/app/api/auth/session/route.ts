import { NextRequest, NextResponse } from "next/server";
import {
  createLocalOwnerSession,
  getAuthenticatedProfile,
  setSessionCookie,
} from "@/lib/auth";
import { getUserSettings } from "@/lib/db";
import { getServiceStatus } from "@/lib/env";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "auth_session_get", 60, 60_000);
  if (rateErr) return rateErr;

  const user = await getAuthenticatedProfile(req);
  const serviceStatus = getServiceStatus();

  if (!user) {
    return NextResponse.json({
      authenticated: false,
      user: null,
      settings: null,
      serviceStatus,
    });
  }

  const settings = await getUserSettings(user.id);
  return NextResponse.json({
    authenticated: true,
    user,
    settings,
    serviceStatus,
  });
}

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "auth_session_post", 20, 60_000);
  if (rateErr) return rateErr;

  const existing = await getAuthenticatedProfile(req);
  const serviceStatus = getServiceStatus();

  if (existing) {
    const settings = await getUserSettings(existing.id);
    return NextResponse.json({
      authenticated: true,
      user: existing,
      settings,
      serviceStatus,
    });
  }

  const { userId, token } = await createLocalOwnerSession();
  const settings = await getUserSettings(userId);
  const res = NextResponse.json({
    authenticated: true,
    user: {
      id: userId,
      email: null,
      name: "Boss",
      picture: null,
      googleConnected: false,
      googleScopes: [],
      authMode: "local",
    },
    settings,
    serviceStatus,
  });
  setSessionCookie(res, token);
  return res;
}

