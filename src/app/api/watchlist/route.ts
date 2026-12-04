import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { addWatchlistItem, listWatchlist, removeWatchlistItem } from "@/lib/db";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const AddWatchlistSchema = z.object({
  symbol: z.string().trim().min(1).max(20),
  name: z.string().trim().min(1).max(80).optional(),
});

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "watchlist_get", 40, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const items = await listWatchlist(auth.user.id);
  return NextResponse.json({ items });
}

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "watchlist_post", 25, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = AddWatchlistSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid stock symbol." }, { status: 400 });
  }

  const item = await addWatchlistItem(
    auth.user.id,
    parsed.data.symbol,
    parsed.data.name || parsed.data.symbol
  );
  return NextResponse.json({ item }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "watchlist_delete", 25, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Watchlist id required." }, { status: 400 });
  }

  const ok = await removeWatchlistItem(id, auth.user.id);
  if (!ok) {
    return NextResponse.json({ error: "Watchlist item not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

