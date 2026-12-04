import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { listMemories } from "@/lib/db";
import { reconcileAndSaveMemories } from "@/lib/memory";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const CreateMemorySchema = z.object({
  content: z.string().trim().min(3).max(350),
  category: z.enum([
    "personal",
    "interests",
    "goals",
    "projects",
    "people",
    "preferences",
    "general",
  ]),
  importance: z.number().int().min(1).max(5).optional(),
});

export async function GET(req: NextRequest) {
  const rateErr = enforceRateLimit(req, "memories_get", 60, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const category = req.nextUrl.searchParams.get("category");
  const all = await listMemories(auth.user.id);
  const filtered =
    category && category !== "all"
      ? all.filter((m) => m.category === category)
      : all;

  return NextResponse.json({ memories: filtered });
}

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "memories_post", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await req.json().catch(() => null);
  const parsed = CreateMemorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid memory payload.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const saved = await reconcileAndSaveMemories(
    auth.user.id,
    [
      {
        content: parsed.data.content,
        category: parsed.data.category,
        importance: parsed.data.importance ?? 4,
      },
    ],
    "manual"
  );

  return NextResponse.json(
    {
      memory: saved[0] ?? null,
      deduplicated: saved.length === 0,
    },
    { status: saved.length > 0 ? 201 : 200 }
  );
}

