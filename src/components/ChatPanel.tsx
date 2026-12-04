"use client";

import { useState } from "react";
import {
  CalendarCheck,
  CalendarPlus,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from "lucide-react";
import type { CalendarEventDraft, ChatMessage, SallyState } from "@/types/sally";

interface ChatPanelProps {
  messages: ChatMessage[];
  sallyState: SallyState;
  liveTranscript: string;
  speechSupported: boolean;
  isSending: boolean;
  onSendMessage: (text: string) => Promise<void>;
  onToggleMic: () => void;
  onStopSpeaking: () => void;
  onSpeakMessage: (text: string) => void;
  onClearHistory: () => Promise<void>;
  onConfirmCalendarEvent: (draft: CalendarEventDraft) => Promise<{
    ok: boolean;
    error?: string;
    needsScope?: boolean;
  }>;
}

export function ChatPanel({
  messages,
  sallyState,
  liveTranscript,
  speechSupported,
  isSending,
  onSendMessage,
  onToggleMic,
  onStopSpeaking,
  onSpeakMessage,
  onClearHistory,
  onConfirmCalendarEvent,
}: ChatPanelProps) {
  const [inputText, setInputText] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [savedEventIds, setSavedEventIds] = useState<Record<string, boolean>>({});
  const [dismissedEventIds, setDismissedEventIds] = useState<Record<string, boolean>>({});
  const [calendarErrors, setCalendarErrors] = useState<Record<string, { msg: string; needsScope?: boolean }>>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isSending) return;
    setInputText("");
    await onSendMessage(trimmed);
  };

  const handleConfirm = async (msgId: string, draft: CalendarEventDraft) => {
    setConfirmingId(msgId);
    const res = await onConfirmCalendarEvent(draft);
    setConfirmingId(null);
    if (res.ok) {
      setSavedEventIds((prev) => ({ ...prev, [msgId]: true }));
      setCalendarErrors((prev) => {
        const copy = { ...prev };
        delete copy[msgId];
        return copy;
      });
    } else {
      setCalendarErrors((prev) => ({
        ...prev,
        [msgId]: {
          msg: res.error || "Could not save event.",
          needsScope: res.needsScope,
        },
      }));
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto flex flex-col gap-4">
      {/* Primary Voice + Text Control Bar */}
      <div className="glass-panel rounded-2xl p-3 sm:p-4 shadow-xl">
        {/* Live Listening Transcript Strip */}
        {(sallyState === "listening" || liveTranscript) && (
          <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-[#00e5ff]/10 border border-[#00e5ff]/35 flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#00e5ff] animate-ping shrink-0" />
            <p className="text-xs sm:text-sm text-[#a6f6ff] font-mono">
              {liveTranscript || "Listening for English or Hinglish command..."}
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
          {/* Large Mic Toggle Button */}
          <button
            type="button"
            onClick={onToggleMic}
            disabled={!speechSupported}
            title={speechSupported ? "Toggle microphone" : "Speech recognition unavailable"}
            className={`h-12 w-12 sm:h-13 sm:w-13 rounded-2xl flex items-center justify-center shrink-0 transition-all cursor-pointer ${
              sallyState === "listening"
                ? "bg-[#00e5ff] text-black shadow-[0_0_25px_rgba(0,229,255,0.65)] scale-105"
                : "bg-[#ff3046] hover:bg-[#ff475b] text-white shadow-[0_0_22px_rgba(255,48,70,0.45)]"
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            {sallyState === "listening" ? (
              <MicOff className="w-5 h-5" />
            ) : (
              <Mic className="w-5 h-5" />
            )}
          </button>

          {/* Stop Speech Interrupt Button */}
          {sallyState === "speaking" && (
            <button
              type="button"
              onClick={onStopSpeaking}
              title="Stop SALLY speaking"
              className="h-12 px-3.5 rounded-2xl bg-zinc-900 border border-[#ff3046]/60 text-[#ff3046] hover:bg-[#ff3046]/15 flex items-center gap-1.5 text-xs font-semibold shrink-0 cursor-pointer transition"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Interrupt</span>
            </button>
          )}

          {/* Text Command Input */}
          <div className="relative flex-1 min-w-[200px]">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder='Command SALLY (English or Hinglish)... e.g. "Aaj ki meetings batao"'
              className="w-full h-12 rounded-2xl bg-black/70 border border-white/15 focus:border-[#ff3046] focus:outline-none px-4 pr-12 text-sm text-white placeholder:text-zinc-500 transition"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isSending}
              aria-label="Send command"
              className="absolute right-1.5 top-1.5 h-9 w-9 rounded-xl bg-white/10 hover:bg-[#ff3046] text-white flex items-center justify-center transition disabled:opacity-30 cursor-pointer"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
            </button>
          </div>
        </form>
      </div>

      {/* Chat History Header + Clear Button */}
      <div className="flex items-center justify-between px-1">
        <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-400">
          Transmission Log ({messages.length})
        </span>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-[#ff3046] transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear conversation</span>
          </button>
        )}
      </div>

      {/* Chat History List */}
      <div className="glass-panel rounded-2xl p-3 sm:p-4 max-h-[420px] overflow-y-auto space-y-3">
        {messages.length === 0 ? (
          <div className="text-center py-8 px-4 space-y-2">
            <p className="text-sm text-zinc-300">
              Standing by, Boss. Say <span className="text-[#00e5ff] font-mono">&ldquo;Hey Sally&rdquo;</span>, tap the microphone, or type a command.
            </p>
            <p className="text-xs text-zinc-500">
              Try: &ldquo;What meetings do I have today?&rdquo; · &ldquo;Schedule a meeting tomorrow at 4 PM&rdquo; · &ldquo;Mere YouTube channel ka haal batao&rdquo;
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            const draft = msg.meta?.calendarDraft;
            const isSaved = savedEventIds[msg.id];
            const isDismissed = dismissedEventIds[msg.id];
            const calErr = calendarErrors[msg.id];

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    isUser
                      ? "bg-[#ff3046]/20 border border-[#ff3046]/40 text-white"
                      : "bg-white/[0.04] border border-white/10 text-zinc-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span
                      className={`font-mono text-[10px] uppercase tracking-widest ${
                        isUser ? "text-[#ff8a98]" : "text-[#00e5ff]"
                      }`}
                    >
                      {isUser ? "BOSS" : "SALLY"}
                    </span>
                    <div className="flex items-center gap-2">
                      {!isUser && (
                        <button
                          type="button"
                          onClick={() => onSpeakMessage(msg.content)}
                          title="Replay voice"
                          className="text-zinc-400 hover:text-[#ff3046] transition cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <span className="font-mono text-[10px] text-zinc-500">
                        {new Date(msg.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                  </div>

                  <p className="whitespace-pre-wrap">{msg.content}</p>

                  {/* Auto-Saved Memory Badges */}
                  {msg.meta?.memoriesSaved && msg.meta.memoriesSaved.length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-[#00e5ff]" />
                      <span className="text-[11px] text-[#00e5ff] font-medium">
                        Remembered:
                      </span>
                      {msg.meta.memoriesSaved.map((memText, i) => (
                        <span
                          key={i}
                          className="text-[11px] px-2 py-0.5 rounded-full bg-[#00e5ff]/10 border border-[#00e5ff]/25 text-zinc-200"
                        >
                          {memText}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Interactive Calendar Confirmation Card */}
                  {draft && !isDismissed && (
                    <div className="mt-3 p-3 rounded-xl bg-black/60 border border-[#00e5ff]/35 space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#00e5ff]">
                        <CalendarPlus className="w-4 h-4" />
                        <span>Calendar Event Confirmation Required</span>
                      </div>
                      <div className="text-xs text-zinc-300 space-y-0.5">
                        <p className="font-semibold text-white">{draft.summary}</p>
                        <p className="font-mono text-[11px] text-zinc-400">
                          {new Date(draft.startIso).toLocaleString()} →{" "}
                          {new Date(draft.endIso).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                        {draft.location && (
                          <p className="text-zinc-400">Location: {draft.location}</p>
                        )}
                      </div>

                      {calErr && (
                        <div className="text-xs text-[#ff8a98] space-y-1.5">
                          <p>{calErr.msg}</p>
                          {calErr.needsScope && (
                            <a
                              href="/api/auth/google?mode=calendar_write"
                              className="inline-block px-3 py-1 rounded-lg bg-[#00e5ff] text-black font-semibold text-xs"
                            >
                              Grant Calendar Event Permission
                            </a>
                          )}
                        </div>
                      )}

                      {isSaved ? (
                        <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
                          <CalendarCheck className="w-4 h-4" />
                          <span>Saved to Google Calendar</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={confirmingId === msg.id}
                            onClick={() => handleConfirm(msg.id, draft)}
                            className="px-3 py-1.5 rounded-lg bg-[#00e5ff] hover:bg-[#3beeff] text-black text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                          >
                            {confirmingId === msg.id ? "Saving..." : "Confirm & Save"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDismissedEventIds((prev) => ({
                                ...prev,
                                [msg.id]: true,
                              }))
                            }
                            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-300 text-xs transition cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

