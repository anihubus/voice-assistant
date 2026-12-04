import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_TX_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifyOAuthTxToken,
} from "@/lib/auth";
import { migrateLocalUserData, saveGoogleTokens, upsertUser } from "@/lib/db";
import { getEnvConfig } from "@/lib/env";
import { exchangeCodeForGoogleTokens, fetchGoogleUserInfo } from "@/lib/google";

function redirectWithError(req: NextRequest, code: string) {
  const base = getEnvConfig().nextAuthUrl || req.nextUrl.origin;
  const target = new URL(`/?google_error=${encodeURIComponent(code)}`, base);
  const res = NextResponse.redirect(target);
  res.cookies.set(OAUTH_TX_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return res;
}

export async function GET(req: NextRequest) {
  const oauthError = req.nextUrl.searchParams.get("error");
  if (oauthError) {
    return redirectWithError(req, oauthError);
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const txToken = req.cookies.get(OAUTH_TX_COOKIE_NAME)?.value;

  if (!code || !state || !txToken) {
    return redirectWithError(req, "invalid_oauth_callback");
  }

  const txPayload = await verifyOAuthTxToken(txToken);
  if (!txPayload || txPayload.state !== state) {
    return redirectWithError(req, "state_mismatch");
  }

  try {
    const tokenRes = await exchangeCodeForGoogleTokens(code, txPayload.codeVerifier);
    const userInfo = await fetchGoogleUserInfo(tokenRes.access_token);
    const googleUserId = `google:${userInfo.sub}`;

    await upsertUser({
      id: googleUserId,
      email: userInfo.email ?? null,
      name: userInfo.name || "Boss",
      picture: userInfo.picture ?? null,
    });

    if (
      txPayload.previousUserId &&
      txPayload.previousUserId.startsWith("local:") &&
      txPayload.previousUserId !== googleUserId
    ) {
      await migrateLocalUserData(txPayload.previousUserId, googleUserId);
    }

    await saveGoogleTokens({
      userId: googleUserId,
      accessToken: tokenRes.access_token,
      refreshToken: tokenRes.refresh_token ?? null,
      expiresAt: Date.now() + (tokenRes.expires_in ?? 3600) * 1000,
      scope: tokenRes.scope ?? "",
    });

    const sessionToken = await signSessionToken({
      sub: googleUserId,
      authMode: "google",
    });

    const base = getEnvConfig().nextAuthUrl || req.nextUrl.origin;
    const res = NextResponse.redirect(new URL("/?google=connected", base));
    setSessionCookie(res, sessionToken);
    res.cookies.set(OAUTH_TX_COOKIE_NAME, "", { path: "/", maxAge: 0 });
    return res;
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    return redirectWithError(req, "token_exchange_failed");
  }
}

