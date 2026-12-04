import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { deleteMemory, updateMemory } from "@/lib/db";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const UpdateMemorySchema = z.object({
  content: z.string().trim().min(3).max(350).optional(),
  category: z
    .enum([
      "personal",
      "interests",
      "goals",
      "projects",
      "people",
      "preferences",
      "general",
    ])
    .optional(),
  importance: z.number().int().min(1).max(5).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "memories_patch", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = UpdateMemorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid memory update." }, { status: 400 });
  }

  const updated = await updateMemory({
    id,
    userId: auth.user.id,
    ...parsed.data,
  });

  if (!updated) {
    return NextResponse.json({ error: "Memory not found." }, { status: 404 });
  }

  return NextResponse.json({ memory: updated });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "memories_delete", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const ok = await deleteMemory(id, auth.user.id);
  if (!ok) {
    return NextResponse.json({ error: "Memory not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

