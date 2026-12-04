import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { getEnvConfig } from "@/lib/env";
import { enforceOrigin, enforceRateLimit } from "@/lib/security";

const TtsSchema = z.object({
  text: z.string().trim().min(1).max(2000),
});

export async function POST(req: NextRequest) {
  const originErr = enforceOrigin(req);
  if (originErr) return originErr;
  const rateErr = enforceRateLimit(req, "tts_post", 30, 60_000);
  if (rateErr) return rateErr;

  const auth = await requireAuth(req);
  if (auth.errorResponse) return auth.errorResponse;

  const cfg = getEnvConfig();
  if (!cfg.elevenLabsApiKey || !cfg.elevenLabsVoiceId) {
    return NextResponse.json(
      {
        error: "ElevenLabs API key or voice ID is not configured.",
        code: "TTS_NOT_CONFIGURED",
      },
      { status: 503 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = TtsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid TTS payload." }, { status: 400 });
  }

  try {
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.elevenLabsVoiceId)}/stream?optimize_streaming_latency=3`;
    const upstream = await fetch(url, {
      method: "POST",
      headers: {
        "xi-api-key": cfg.elevenLabsApiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: parsed.data.text,
        model_id: "eleven_multilingual_v2",
        voice_settings: {
          stability: 0.45,
          similarity_boost: 0.78,
          style: 0.35,
          use_speaker_boost: true,
        },
      }),
    });

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => "");
      return NextResponse.json(
        { error: `ElevenLabs error (${upstream.status}): ${errText.slice(0, 200)}` },
        { status: 502 }
      );
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to stream TTS audio.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

