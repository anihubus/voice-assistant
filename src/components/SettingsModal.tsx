"use client";

import { useState } from "react";
import { CheckCircle2, Globe, LogOut, Shield, Smartphone, X } from "lucide-react";
import type { UserProfile, UserSettings } from "@/types/sally";

interface ServiceStatus {
  geminiConfigured: boolean;
  elevenLabsConfigured: boolean;
  googleOAuthConfigured: boolean;
  databaseMode: string;
  redirectUri: string;
}

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfile | null;
  settings: UserSettings;
  serviceStatus: ServiceStatus | null;
  onSaveSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onDisconnectGoogle: () => Promise<void>;
}

export function SettingsModal({
  open,
  onClose,
  user,
  settings,
  serviceStatus,
  onSaveSettings,
  onDisconnectGoogle,
}: SettingsModalProps) {
  const [bossName, setBossName] = useState(settings.bossName);
  const [voiceLanguage, setVoiceLanguage] = useState(settings.voiceLanguage);
  const [wakePhraseEnabled, setWakePhraseEnabled] = useState(
    settings.wakePhraseEnabled
  );
  const [autoSpeak, setAutoSpeak] = useState(settings.autoSpeak);
  const [timeZone, setTimeZone] = useState(settings.timeZone);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await onSaveSettings({
      bossName,
      voiceLanguage,
      wakePhraseEnabled,
      autoSpeak,
      timeZone,
    });
    setSaving(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-xl glass-panel rounded-2xl p-5 sm:p-6 space-y-5 border border-white/15 my-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold tracking-wider text-white">
              SALLY SYSTEM SETTINGS &amp; PROFILE
            </h2>
            <p className="text-xs text-zinc-400">
              Voice, personality, Google OAuth, and diagnostics
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Profile & Google Account */}
        <div className="rounded-xl bg-black/60 border border-white/10 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {user?.picture ? (
                <img
                  src={user.picture}
                  alt={user.name}
                  className="w-10 h-10 rounded-full border border-[#00e5ff]/50"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#ff3046]/25 border border-[#ff3046] flex items-center justify-center font-display text-sm font-bold text-white">
                  B
                </div>
              )}
              <div>
                <p className="text-sm font-semibold text-white">
                  {user?.name || "Boss"}
                </p>
                <p className="text-xs text-zinc-400">
                  {user?.email || "Local Session"}
                </p>
              </div>
            </div>

            {user?.googleConnected ? (
              <button
                type="button"
                onClick={onDisconnectGoogle}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-[#ff3046]/25 text-xs text-zinc-200 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Disconnect Google</span>
              </button>
            ) : (
              <a
                href="/api/auth/google?mode=standard"
                className="px-3.5 py-2 rounded-lg bg-[#ff3046] hover:bg-[#ff495d] text-xs font-semibold text-white"
              >
                Sign in with Google
              </a>
            )}
          </div>

          {user?.googleConnected && (
            <div className="text-[11px] text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Google OAuth connected (YouTube Read-Only &amp; Calendar)</span>
            </div>
          )}
        </div>

        {/* Preferences Form */}
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <span className="text-zinc-400">How SALLY addresses you</span>
              <input
                type="text"
                value={bossName}
                onChange={(e) => setBossName(e.target.value)}
                className="w-full h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-white focus:border-[#ff3046] focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-zinc-400">Speech Recognition Language</span>
              <select
                value={voiceLanguage}
                onChange={(e) =>
                  setVoiceLanguage(e.target.value as "en-IN" | "en-US")
                }
                className="w-full h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-white focus:border-[#ff3046] focus:outline-none"
              >
                <option value="en-IN">English &amp; Hinglish (en-IN)</option>
                <option value="en-US">English US (en-US)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs sm:col-span-2">
              <span className="text-zinc-400 flex items-center gap-1">
                <Globe className="w-3.5 h-3.5" /> Time Zone (for Calendar &amp; Morning Brief)
              </span>
              <input
                type="text"
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                placeholder="Asia/Kolkata"
                className="w-full h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-white font-mono focus:border-[#00e5ff] focus:outline-none"
              />
            </label>
          </div>

          <div className="space-y-2">
            <label className="flex items-center justify-between p-3 rounded-xl bg-black/50 border border-white/10 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-white">
                  &ldquo;Hey Sally&rdquo; Wake Phrase
                </p>
                <p className="text-[11px] text-zinc-400">
                  Active while the SALLY tab/app is open in foreground
                </p>
              </div>
              <input
                type="checkbox"
                checked={wakePhraseEnabled}
                onChange={(e) => setWakePhraseEnabled(e.target.checked)}
                className="accent-[#00e5ff] w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between p-3 rounded-xl bg-black/50 border border-white/10 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-white">
                  Auto-Speak Responses (ElevenLabs)
                </p>
                <p className="text-[11px] text-zinc-400">
                  Stream SALLY&apos;s voice reply automatically when ready
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="accent-[#ff3046] w-4 h-4"
              />
            </label>
          </div>

          {/* Server Service Health */}
          {serviceStatus && (
            <div className="rounded-xl bg-black/50 border border-white/10 p-3 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-mono text-zinc-300 uppercase tracking-wider">
                <Shield className="w-3.5 h-3.5 text-[#00e5ff]" />
                <span>Server Integration Status</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-zinc-400">
                <span>
                  Gemini 2.5 Flash:{" "}
                  <strong
                    className={
                      serviceStatus.geminiConfigured
                        ? "text-emerald-400"
                        : "text-[#ff3046]"
                    }
                  >
                    {serviceStatus.geminiConfigured ? "Ready" : "Missing Key"}
                  </strong>
                </span>
                <span>
                  ElevenLabs Voice:{" "}
                  <strong
                    className={
                      serviceStatus.elevenLabsConfigured
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }
                  >
                    {serviceStatus.elevenLabsConfigured ? "Ready" : "Not Set"}
                  </strong>
                </span>
                <span>
                  Google OAuth:{" "}
                  <strong
                    className={
                      serviceStatus.googleOAuthConfigured
                        ? "text-emerald-400"
                        : "text-amber-400"
                    }
                  >
                    {serviceStatus.googleOAuthConfigured ? "Configured" : "Not Set"}
                  </strong>
                </span>
                <span>
                  Database: <strong className="text-[#00e5ff]">{serviceStatus.databaseMode}</strong>
                </span>
              </div>
            </div>
          )}

          {/* PWA Mobile Tip */}
          <div className="rounded-xl bg-[#00e5ff]/5 border border-[#00e5ff]/20 p-3 text-[11px] text-zinc-300 flex items-start gap-2">
            <Smartphone className="w-4 h-4 text-[#00e5ff] shrink-0 mt-0.5" />
            <span>
              Install on mobile: In Android Chrome tap <strong>Add to Home screen</strong>; on iPhone Safari tap <strong>Share → Add to Home Screen</strong>.
            </span>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-white/10 text-xs text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#ff3046] hover:bg-[#ff495d] text-xs font-semibold text-white cursor-pointer"
            >
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

