import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getAuthenticatedProfile,
  OAUTH_TX_COOKIE_NAME,
  signOAuthTxToken,
} from "@/lib/auth";
import { getEnvConfig } from "@/lib/env";
import { buildGoogleAuthUrl, generatePkcePair } from "@/lib/google";
import { enforceRateLimit } from "@/lib/security";

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "auth_google_start", 20, 60_000);
  if (rateErr) return rateErr;

  const cfg = getEnvConfig();
  if (!cfg.googleClientId || !cfg.googleClientSecret) {
    const redirectUrl = new URL("/?google_error=missing_credentials", req.url);
    return NextResponse.redirect(redirectUrl);
  }

  const modeParam = req.nextUrl.searchParams.get("mode");
  const scopeMode =
    modeParam === "readonly" || modeParam === "calendar_write"
      ? modeParam
      : "standard";

  const currentProfile = await getAuthenticatedProfile(req);
  const state = crypto.randomBytes(24).toString("hex");
  const { codeVerifier, codeChallenge } = generatePkcePair();

  const authUrl = buildGoogleAuthUrl({
    state,
    codeChallenge,
    scopeMode,
  });

  const txToken = await signOAuthTxToken({
    state,
    codeVerifier,
    previousUserId: currentProfile?.id ?? null,
    scopeMode,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(OAUTH_TX_COOKIE_NAME, txToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 10,
  });
  return res;
}

