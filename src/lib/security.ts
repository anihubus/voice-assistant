import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "./rate-limit";

export function getClientIdentifier(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return req.headers.get("x-real-ip")?.trim() || "local-client";
}

export function enforceOrigin(req: NextRequest): NextResponse | null {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return null;
  }
  const origin = req.headers.get("origin");
  if (!origin) {
    return null;
  }
  const host = req.headers.get("host");
  if (!host) {
    return null;
  }
  try {
    const originUrl = new URL(origin);
    if (originUrl.host !== host) {
      return NextResponse.json(
        { error: "Cross-origin request rejected." },
        { status: 403 }
      );
    }
  } catch {
    return NextResponse.json({ error: "Invalid Origin header." }, { status: 400 });
  }
  return null;
}

export function enforceRateLimit(
  req: NextRequest,
  bucketName: string,
  limit = 40,
  windowMs = 60_000
): NextResponse | null {
  const ip = getClientIdentifier(req);
  const res = checkRateLimit(`${bucketName}:${ip}`, limit, windowMs);
  if (!res.allowed) {
    return NextResponse.json(
      {
        error: "Rate limit exceeded. Slow down for a moment, Boss.",
        retryAfterSeconds: res.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(res.retryAfterSeconds),
        },
      }
    );
  }
  return null;
}

