import crypto from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { SignJWT, jwtVerify } from "jose";
import { getServerSecret } from "./crypto";
import { getGoogleTokens, getUserById, upsertUser } from "./db";
import type { UserProfile } from "@/types/sally";

export const SESSION_COOKIE_NAME = "sally_session";
export const OAUTH_TX_COOKIE_NAME = "sally_oauth_tx";

interface SessionPayload {
  sub: string;
  authMode: "google" | "local";
}

interface OAuthTxPayload {
  state: string;
  codeVerifier: string;
  previousUserId: string | null;
  scopeMode: "standard" | "readonly" | "calendar_write";
}

function getJwtKey(): Uint8Array {
  return new TextEncoder().encode(getServerSecret());
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ authMode: payload.authMode })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(getJwtKey());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey());
    if (!payload.sub) return null;
    return {
      sub: payload.sub,
      authMode: payload.authMode === "google" ? "google" : "local",
    };
  } catch {
    return null;
  }
}

export async function signOAuthTxToken(payload: OAuthTxPayload): Promise<string> {
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(getJwtKey());
}

export async function verifyOAuthTxToken(token: string): Promise<OAuthTxPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtKey());
    if (typeof payload.state !== "string" || typeof payload.codeVerifier !== "string") {
      return null;
    }
    return {
      state: payload.state,
      codeVerifier: payload.codeVerifier,
      previousUserId:
        typeof payload.previousUserId === "string" ? payload.previousUserId : null,
      scopeMode:
        payload.scopeMode === "readonly" || payload.scopeMode === "calendar_write"
          ? payload.scopeMode
          : "standard",
    };
  } catch {
    return null;
  }
}

export function setSessionCookie(res: NextResponse, token: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getSessionFromRequest(req?: NextRequest): Promise<SessionPayload | null> {
  let token: string | undefined;
  if (req) {
    token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  } else {
    const cookieStore = await cookies();
    token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  }
  if (!token) return null;
  return verifySessionToken(token);
}

export async function getAuthenticatedProfile(req?: NextRequest): Promise<UserProfile | null> {
  const session = await getSessionFromRequest(req);
  if (!session) return null;

  const user = await getUserById(session.sub);
  if (!user) {
    // Rehydrate user row if DB was reset while session cookie remained valid
    await upsertUser({
      id: session.sub,
      name: session.authMode === "google" ? "Boss" : "Boss (Local)",
    });
  }

  const tokens = await getGoogleTokens(session.sub);
  const scopes = tokens?.scope ? tokens.scope.split(/\s+/).filter(Boolean) : [];

  return {
    id: session.sub,
    email: user?.email ?? null,
    name: user?.name ?? "Boss",
    picture: user?.picture ?? null,
    googleConnected: Boolean(tokens),
    googleScopes: scopes,
    authMode: session.authMode,
  };
}

export async function requireAuth(
  req: NextRequest
): Promise<{ user: UserProfile; errorResponse: null } | { user: null; errorResponse: NextResponse }> {
  const profile = await getAuthenticatedProfile(req);
  if (!profile) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Authentication required. Please initialize your SALLY session or sign in with Google." },
        { status: 401 }
      ),
    };
  }
  return { user: profile, errorResponse: null };
}

export async function createLocalOwnerSession(): Promise<{
  userId: string;
  token: string;
}> {
  const userId = `local:${crypto.randomUUID()}`;
  await upsertUser({
    id: userId,
    name: "Boss",
    email: null,
    picture: null,
  });
  const token = await signSessionToken({ sub: userId, authMode: "local" });
  return { userId, token };
}

