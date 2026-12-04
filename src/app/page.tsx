"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Brain,
  CheckCircle2,
  Mic,
  Radio,
  Settings,
  Sunrise,
  Youtube,
} from "lucide-react";
import { ChatPanel } from "@/components/ChatPanel";
import { GoogleWorkspacePanel } from "@/components/GoogleWorkspacePanel";
import { MeetingModePanel } from "@/components/MeetingModePanel";
import { MorningBriefPanel } from "@/components/MorningBriefPanel";
import { SallyCore } from "@/components/SallyCore";
import { SettingsModal } from "@/components/SettingsModal";
import { useSallyVoice } from "@/hooks/useSallyVoice";
import type {
  CalendarEventDraft,
  ChatMessage,
  SallyState,
  UserProfile,
  UserSettings,
} from "@/types/sally";

type ActiveTab = "assistant" | "google" | "meeting" | "brief";

interface ServiceStatus {
  geminiConfigured: boolean;
  elevenLabsConfigured: boolean;
  googleOAuthConfigured: boolean;
  databaseMode: string;
  redirectUri: string;
}

const DEFAULT_SETTINGS: UserSettings = {
  wakePhraseEnabled: true,
  autoSpeak: true,
  voiceLanguage: "en-IN",
  bossName: "Boss",
  timeZone: "Asia/Kolkata",
};

export default function SallyDashboardPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("assistant");
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [serviceStatus, setServiceStatus] = useState<ServiceStatus | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [meetingRecording, setMeetingRecording] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Bootstrap session + load chat history
  useEffect(() => {
    const init = async () => {
      const params = new URLSearchParams(window.location.search);
      const googleConnectedParam = params.get("google") === "connected";
      const googleErrorParam = params.get("google_error");
      if (googleConnectedParam || googleErrorParam) {
        window.history.replaceState({}, "", "/");
      }

      let res = await fetch("/api/auth/session");
      let data = await res.json();

      if (!data.authenticated) {
        res = await fetch("/api/auth/session", { method: "POST" });
        data = await res.json();
      }

      if (googleConnectedParam) {
        setBanner({
          type: "success",
          text: "Google account connected, Boss. YouTube Studio and Calendar are live.",
        });
      } else if (googleErrorParam) {
        setBanner({
          type: "error",
          text: `Google sign-in failed (${googleErrorParam}). Check your OAuth redirect URI and credentials.`,
        });
      }

      if (data.user) setUser(data.user);
      if (data.settings) setSettings(data.settings);
      if (data.serviceStatus) setServiceStatus(data.serviceStatus);

      const chatRes = await fetch("/api/chat");
      if (chatRes.ok) {
        const chatData = await chatRes.json();
        setMessages(chatData.messages ?? []);
      }
    };

    void init();
  }, []);

  const handleSendRef = useCallback(
    async (text: string, speakFn?: (reply: string) => Promise<void>) => {
      const clean = text.trim();
      if (!clean) return;

      const optimisticUser: ChatMessage = {
        id: `temp-${Date.now()}`,
        role: "user",
        content: clean,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, optimisticUser]);
      setIsSending(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: clean,
            timeZone: settings.timeZone,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          setMessages((prev) => [
            ...prev.filter((m) => m.id !== optimisticUser.id),
            optimisticUser,
            {
              id: `err-${Date.now()}`,
              role: "assistant",
              content:
                data.error ||
                "Neural link interrupted, Boss. Check your API configuration.",
              createdAt: new Date().toISOString(),
            },
          ]);
          return;
        }

        setMessages((prev) => [
          ...prev.filter((m) => m.id !== optimisticUser.id),
          data.userMessage,
          data.assistantMessage,
        ]);

        if (settings.autoSpeak && speakFn && data.assistantMessage?.content) {
          void speakFn(data.assistantMessage.content);
        }
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: `net-err-${Date.now()}`,
            role: "assistant",
            content:
              "Network connection unstable, Boss. Verify your internet connection and retry.",
            createdAt: new Date().toISOString(),
          },
        ]);
      } finally {
        setIsSending(false);
      }
    },
    [settings.autoSpeak, settings.timeZone]
  );

  // Use a stable callback bridge so useSallyVoice can call speak after handleSendRef
  const speakBridgeRef = { current: undefined as ((t: string) => Promise<void>) | undefined };

  const voice = useSallyVoice({
    language: settings.voiceLanguage,
    wakePhraseEnabled: settings.wakePhraseEnabled,
    suspended: activeTab === "meeting" && meetingRecording,
    onTranscriptReady: (text) => {
      setActiveTab("assistant");
      void handleSendRef(text, voice.speak);
    },
  });
  speakBridgeRef.current = voice.speak;

  const sallyState: SallyState = isSending ? "thinking" : voice.derivedState;

  const handleCoreClick = () => {
    if (voice.isSpeaking) {
      voice.stopSpeaking();
    } else if (voice.isListening) {
      voice.stopListening();
    } else {
      void voice.startListening();
    }
  };

  const handleClearHistory = async () => {
    await fetch("/api/chat", { method: "DELETE" });
    setMessages([]);
  };

  const handleConfirmCalendarEvent = async (draft: CalendarEventDraft) => {
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        confirmed: true,
        summary: draft.summary,
        description: draft.description,
        location: draft.location,
        startIso: draft.startIso,
        endIso: draft.endIso,
        timeZone: draft.timeZone || settings.timeZone,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        error: data.error || "Failed to create event.",
        needsScope: data.code === "CALENDAR_WRITE_SCOPE_REQUIRED",
      };
    }
    return { ok: true };
  };

  const handleSaveSettings = async (patch: Partial<UserSettings>) => {
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = await res.json();
      setSettings(data.settings);
    }
  };

  const handleDisconnectGoogle = async () => {
    await fetch("/api/auth/logout?disconnectGoogle=true", { method: "POST" });
    setUser((prev) =>
      prev ? { ...prev, googleConnected: false, googleScopes: [] } : prev
    );
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top HUD Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-black/75 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Brand + Wake Phrase Status */}
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#ff3046] to-[#6d0613] shadow-[0_0_16px_rgba(255,48,70,0.65)] flex items-center justify-center font-display text-xs font-bold text-white">
              S
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-display text-sm sm:text-base font-bold tracking-[0.22em] text-white">
                  SALLY
                </span>
                <span
                  className={`font-mono text-[10px] px-2 py-0.5 rounded-full border ${
                    voice.wakeStatus === "armed"
                      ? "bg-[#00e5ff]/10 border-[#00e5ff]/40 text-[#00e5ff]"
                      : voice.wakeStatus === "paused"
                        ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                        : "bg-white/5 border-white/15 text-zinc-400"
                  }`}
                >
                  {voice.wakeStatus === "armed"
                    ? 'WAKE: "HEY SALLY"'
                    : voice.wakeStatus === "paused"
                      ? "WAKE: PAUSED"
                      : "WAKE: OFF"}
                </span>
              </div>
              <p className="text-[10px] font-mono text-zinc-500 hidden sm:block">
                Personal Voice AI · Active while open
              </p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5">
            <button
              type="button"
              onClick={() => setActiveTab("assistant")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer shrink-0 ${
                activeTab === "assistant"
                  ? "bg-[#ff3046] text-white shadow-[0_0_16px_rgba(255,48,70,0.4)]"
                  : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Core</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("google")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer shrink-0 ${
                activeTab === "google"
                  ? "bg-[#ff3046] text-white shadow-[0_0_16px_rgba(255,48,70,0.4)]"
                  : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"
              }`}
            >
              <Youtube className="w-3.5 h-3.5" />
              <span>YouTube &amp; Calendar</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("meeting")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer shrink-0 ${
                activeTab === "meeting"
                  ? "bg-[#ff3046] text-white shadow-[0_0_16px_rgba(255,48,70,0.4)]"
                  : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Meeting</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("brief")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer shrink-0 ${
                activeTab === "brief"
                  ? "bg-[#ff3046] text-white shadow-[0_0_16px_rgba(255,48,70,0.4)]"
                  : "bg-white/[0.04] text-zinc-300 hover:bg-white/10"
              }`}
            >
              <Sunrise className="w-3.5 h-3.5" />
              <span>Morning Brief</span>
            </button>

            <Link
              href="/memory"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.04] text-zinc-300 hover:bg-white/10 hover:text-[#00e5ff] transition shrink-0"
            >
              <Brain className="w-3.5 h-3.5" />
              <span>Memory</span>
            </Link>
          </nav>

          {/* Google Account + Settings */}
          <div className="flex items-center gap-2">
            {user?.googleConnected ? (
              <button
                type="button"
                onClick={() => setActiveTab("google")}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Google Live</span>
              </button>
            ) : (
              <a
                href="/api/auth/google?mode=standard"
                className="px-3 py-1.5 rounded-xl bg-[#00e5ff]/15 hover:bg-[#00e5ff]/25 border border-[#00e5ff]/40 text-[#99f4ff] text-xs font-medium transition"
              >
                Connect Google
              </a>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open Settings"
              className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/10 border border-white/10 text-zinc-300 hover:text-white transition cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 space-y-5">
        {banner && (
          <div
            className={`max-w-4xl mx-auto rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
              banner.type === "success"
                ? "bg-emerald-500/15 border border-emerald-500/35 text-emerald-200"
                : "bg-[#ff3046]/15 border border-[#ff3046]/40 text-[#ff9aa6]"
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="underline text-[11px] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {voice.voiceNotice && (
          <div className="max-w-4xl mx-auto rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-3">
            <span>{voice.voiceNotice}</span>
            <button
              type="button"
              onClick={() => voice.setVoiceNotice(null)}
              className="underline text-[11px] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === "assistant" && (
          <div className="space-y-4">
            <SallyCore
              state={sallyState}
              audioLevel={voice.audioLevel}
              onClick={handleCoreClick}
            />
            <ChatPanel
              messages={messages}
              sallyState={sallyState}
              liveTranscript={voice.liveTranscript}
              speechSupported={voice.speechSupported}
              isSending={isSending}
              onSendMessage={(text) => handleSendRef(text, voice.speak)}
              onToggleMic={handleCoreClick}
              onStopSpeaking={voice.stopSpeaking}
              onSpeakMessage={(text) => void voice.speak(text)}
              onClearHistory={handleClearHistory}
              onConfirmCalendarEvent={handleConfirmCalendarEvent}
            />
          </div>
        )}

        {activeTab === "google" && (
          <GoogleWorkspacePanel
            user={user}
            googleOAuthConfigured={Boolean(serviceStatus?.googleOAuthConfigured)}
            timeZone={settings.timeZone}
          />
        )}

        {activeTab === "meeting" && (
          <MeetingModePanel
            language={settings.voiceLanguage}
            onRecordingStateChange={setMeetingRecording}
          />
        )}

        {activeTab === "brief" && (
          <MorningBriefPanel timeZone={settings.timeZone} />
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        user={user}
        settings={settings}
        serviceStatus={serviceStatus}
        onSaveSettings={handleSaveSettings}
        onDisconnectGoogle={handleDisconnectGoogle}
      />
    </div>
  );
}
