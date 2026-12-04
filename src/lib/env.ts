export function getEnvConfig() {
  const nextAuthUrl =
    process.env.NEXTAUTH_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

  return {
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
    elevenLabsApiKey: process.env.ELEVENLABS_API_KEY?.trim() || "",
    elevenLabsVoiceId: process.env.ELEVENLABS_VOICE_ID?.trim() || "",
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || "",
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
    googleRedirectUri:
      process.env.GOOGLE_REDIRECT_URI?.trim() || `${nextAuthUrl.replace(/\/$/, "")}/api/auth/google/callback`,
    databaseUrl: process.env.DATABASE_URL?.trim() || "",
    nextAuthSecret: process.env.NEXTAUTH_SECRET?.trim() || "",
    nextAuthUrl: nextAuthUrl.replace(/\/$/, ""),
  };
}

export function getServiceStatus() {
  const cfg = getEnvConfig();
  return {
    geminiConfigured: Boolean(cfg.geminiApiKey),
    elevenLabsConfigured: Boolean(cfg.elevenLabsApiKey && cfg.elevenLabsVoiceId),
    googleOAuthConfigured: Boolean(cfg.googleClientId && cfg.googleClientSecret),
    databaseMode: cfg.databaseUrl.startsWith("postgres") ? "postgresql" : "local-file",
    redirectUri: cfg.googleRedirectUri,
  };
}

