"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardCopy,
  Download,
  Loader2,
  Mic,
  Radio,
  ShieldAlert,
  Sparkles,
  Square,
} from "lucide-react";
import type { MeetingSummaryData } from "@/types/sally";

interface SpeechRecLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface MeetingModePanelProps {
  language: "en-IN" | "en-US";
  onRecordingStateChange?: (recording: boolean) => void;
}

export function MeetingModePanel({
  language,
  onRecordingStateChange,
}: MeetingModePanelProps) {
  const [title, setTitle] = useState("");
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimText, setInterimText] = useState("");
  const [recError, setRecError] = useState<string | null>(null);

  const [summarizing, setSummarizing] = useState(false);
  const [summaryResult, setSummaryResult] = useState<MeetingSummaryData | null>(null);
  const [savingMemories, setSavingMemories] = useState(false);
  const [memorySavedNotice, setMemorySavedNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pastMeetings, setPastMeetings] = useState<MeetingSummaryData[]>([]);

  const recRef = useRef<SpeechRecLike | null>(null);
  const keepRecordingRef = useRef(false);

  useEffect(() => {
    onRecordingStateChange?.(isRecording);
  }, [isRecording, onRecordingStateChange]);

  const loadPastMeetings = useCallback(async () => {
    try {
      const res = await fetch("/api/meetings");
      if (res.ok) {
        const data = await res.json();
        setPastMeetings(data.meetings ?? []);
      }
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/meetings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.meetings) {
          setPastMeetings(data.meetings);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const stopRecording = useCallback(() => {
    keepRecordingRef.current = false;
    setIsRecording(false);
    setInterimText("");
    if (recRef.current) {
      try {
        recRef.current.onend = null;
        recRef.current.stop();
      } catch {
        // Ignore
      }
      recRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      keepRecordingRef.current = false;
      if (recRef.current) {
        try {
          recRef.current.onend = null;
          recRef.current.stop();
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  const startRecording = async () => {
    if (!consentConfirmed) {
      setRecError(
        "Please confirm that all meeting participants consent to recording before starting."
      );
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setRecError(
        "Live browser transcription is unavailable in this browser. You can paste transcript notes directly below."
      );
      return;
    }

    setRecError(null);
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      setRecError("Microphone permission denied.");
      return;
    }

    keepRecordingRef.current = true;
    setIsRecording(true);

    const launch = () => {
      if (!keepRecordingRef.current) return;
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = language;

      rec.onresult = (event) => {
        let finalSeg = "";
        let interimSeg = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i];
          const text = item[0]?.transcript ?? "";
          if (item.isFinal) {
            finalSeg += `${text} `;
          } else {
            interimSeg += text;
          }
        }
        if (finalSeg) {
          setTranscript((prev) => `${prev}${prev && !prev.endsWith("\n") ? " " : ""}${finalSeg.trim()}`);
        }
        setInterimText(interimSeg);
      };

      rec.onerror = (event) => {
        if (event.error === "not-allowed") {
          setRecError("Microphone access blocked.");
          stopRecording();
        }
      };

      rec.onend = () => {
        if (keepRecordingRef.current) {
          setTimeout(launch, 300);
        }
      };

      recRef.current = rec;
      try {
        rec.start();
      } catch {
        stopRecording();
      }
    };

    launch();
  };

  const handleSummarize = async () => {
    const fullText = `${transcript} ${interimText}`.trim();
    if (fullText.length < 10) {
      setRecError("Capture or enter at least a few sentences of meeting notes first.");
      return;
    }
    if (isRecording) stopRecording();

    setSummarizing(true);
    setRecError(null);
    setMemorySavedNotice(null);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "summarize",
          title: title.trim() || "Meeting Briefing",
          transcript: fullText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRecError(data.error || "Failed to generate meeting summary.");
      } else {
        setSummaryResult(data.meeting);
        await loadPastMeetings();
      }
    } finally {
      setSummarizing(false);
    }
  };

  const handleSaveNotesToMemory = async () => {
    if (!summaryResult) return;
    const candidates = [
      ...summaryResult.memoryCandidates,
      ...summaryResult.actionItems.map(
        (a) => `Meeting action (${a.owner}): ${a.task}${a.due ? ` [Due: ${a.due}]` : ""}`
      ),
    ].slice(0, 12);

    if (candidates.length === 0) {
      setMemorySavedNotice("No durable personal notes to save from this meeting.");
      return;
    }

    setSavingMemories(true);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_memories",
          items: candidates,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setMemorySavedNotice(`Saved ${data.savedCount} approved meeting note(s) to SALLY Memory.`);
      }
    } finally {
      setSavingMemories(false);
    }
  };

  const formatMarkdownSummary = (m: MeetingSummaryData): string => {
    return `# ${m.title}\nDate: ${new Date(m.createdAt).toLocaleString()}\n\n## Summary\n${m.summary}\n\n## Key Discussion Points\n${m.keyPoints.map((p) => `- ${p}`).join("\n") || "- None"}\n\n## Decisions\n${m.decisions.map((d) => `- ${d}`).join("\n") || "- None"}\n\n## Action Items\n${m.actionItems.map((a) => `- [${a.owner}] ${a.task}${a.due ? ` (Due: ${a.due})` : ""}`).join("\n") || "- None"}\n`;
  };

  const handleCopy = async () => {
    if (!summaryResult) return;
    await navigator.clipboard.writeText(formatMarkdownSummary(summaryResult));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExport = () => {
    if (!summaryResult) return;
    const blob = new Blob([formatMarkdownSummary(summaryResult)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${summaryResult.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full max-w-5xl mx-auto space-y-4">
      {/* Live Recording Status Banner */}
      {isRecording && (
        <div className="rounded-2xl bg-[#ff3046]/20 border border-[#ff3046] px-4 py-3 flex items-center justify-between gap-3 animate-pulse">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
            <Radio className="w-5 h-5 text-[#ff3046]" />
            <span>RECORDING ACTIVE — Capturing microphone &amp; speaker audio</span>
          </div>
          <button
            type="button"
            onClick={stopRecording}
            className="px-3 py-1.5 rounded-lg bg-[#ff3046] text-white text-xs font-semibold cursor-pointer"
          >
            Stop
          </button>
        </div>
      )}

      <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold tracking-wider text-white">
              MEETING MODE
            </h2>
            <p className="text-xs text-zinc-400">
              Capture live discussions (in-person or speaker calls), summarize key points, and extract action items.
            </p>
          </div>
        </div>

        {/* Participant Consent Requirement */}
        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 cursor-pointer">
          <input
            type="checkbox"
            checked={consentConfirmed}
            onChange={(e) => setConsentConfirmed(e.target.checked)}
            className="mt-0.5 accent-[#ff3046]"
          />
          <span className="text-xs text-amber-100 leading-relaxed">
            <ShieldAlert className="w-3.5 h-3.5 inline mr-1 text-amber-400" />
            I confirm that all meeting participants have been notified and consent to live audio transcription.
          </span>
        </label>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Meeting title (e.g. Q2 Product Roadmap)"
            className="flex-1 min-w-[200px] h-11 rounded-xl bg-black/60 border border-white/15 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#ff3046] focus:outline-none"
          />

          {!isRecording ? (
            <button
              type="button"
              onClick={startRecording}
              className="h-11 px-4 rounded-xl bg-[#ff3046] hover:bg-[#ff495d] text-white text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-[0_0_20px_rgba(255,48,70,0.4)] cursor-pointer transition"
            >
              <Mic className="w-4 h-4" />
              <span>Start Recording</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="h-11 px-4 rounded-xl bg-zinc-900 border border-[#ff3046] text-[#ff3046] text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
              <span>Stop Recording</span>
            </button>
          )}

          <button
            type="button"
            disabled={summarizing}
            onClick={handleSummarize}
            className="h-11 px-4 rounded-xl bg-[#00e5ff] hover:bg-[#3beeff] text-black text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer transition disabled:opacity-50"
          >
            {summarizing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            <span>Analyze &amp; Summarize</span>
          </button>
        </div>

        {recError && (
          <div className="rounded-xl bg-[#ff3046]/15 border border-[#ff3046]/40 px-3.5 py-2.5 text-xs text-[#ff9aa6]">
            {recError}
          </div>
        )}

        {/* Live Transcript Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-widest text-zinc-400">
              Live Transcript
            </span>
            {interimText && (
              <span className="font-mono text-[11px] text-[#00e5ff] animate-pulse">
                Capturing: {interimText}
              </span>
            )}
          </div>
          <textarea
            rows={6}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Start recording to transcribe speech automatically, or paste meeting notes here..."
            className="w-full rounded-xl bg-black/70 border border-white/15 p-3.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-[#00e5ff] focus:outline-none"
          />
        </div>
      </div>

      {/* Generated Meeting Summary Review */}
      {summaryResult && (
        <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-4 border border-[#00e5ff]/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">
                {summaryResult.title}
              </h3>
              <p className="font-mono text-[11px] text-zinc-400">
                Ready for Boss review
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white cursor-pointer"
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                <span>{copied ? "Copied!" : "Copy"}</span>
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export .md</span>
              </button>
              <button
                type="button"
                disabled={savingMemories}
                onClick={handleSaveNotesToMemory}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#ff3046] hover:bg-[#ff495d] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{savingMemories ? "Saving..." : "Approve & Save to Memory"}</span>
              </button>
            </div>
          </div>

          {memorySavedNotice && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3.5 py-2 text-xs text-emerald-300">
              {memorySavedNotice}
            </div>
          )}

          <div className="rounded-xl bg-black/60 border border-white/10 p-3.5">
            <p className="font-mono text-[11px] uppercase tracking-widest text-[#00e5ff] mb-1">
              Executive Summary
            </p>
            <p className="text-sm text-zinc-200 leading-relaxed">
              {summaryResult.summary}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-400">
                Key Discussion Points
              </p>
              <ul className="space-y-1.5 text-xs text-zinc-200 list-disc list-inside">
                {summaryResult.keyPoints.length > 0
                  ? summaryResult.keyPoints.map((pt, i) => <li key={i}>{pt}</li>)
                  : <li className="text-zinc-500 list-none">None identified.</li>}
              </ul>
            </div>

            <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-widest text-zinc-400">
                Decisions
              </p>
              <ul className="space-y-1.5 text-xs text-zinc-200 list-disc list-inside">
                {summaryResult.decisions.length > 0
                  ? summaryResult.decisions.map((d, i) => <li key={i}>{d}</li>)
                  : <li className="text-zinc-500 list-none">No explicit decisions recorded.</li>}
              </ul>
            </div>
          </div>

          <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-2">
            <p className="font-mono text-[11px] uppercase tracking-widest text-[#ff3046]">
              Action Items &amp; Responsibilities
            </p>
            {summaryResult.actionItems.length === 0 ? (
              <p className="text-xs text-zinc-500">No explicit action items detected.</p>
            ) : (
              <div className="space-y-2">
                {summaryResult.actionItems.map((item, i) => (
                  <div
                    key={i}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.04] border border-white/5 text-xs"
                  >
                    <span className="text-white">{item.task}</span>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-[#00e5ff]/15 text-[#00e5ff]">
                        {item.owner}
                      </span>
                      {item.due && (
                        <span className="px-2 py-0.5 rounded bg-white/10 text-zinc-300">
                          Due: {item.due}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Past Saved Meetings */}
      {pastMeetings.length > 0 && (
        <div className="glass-panel rounded-2xl p-4 space-y-2.5">
          <h4 className="font-mono text-xs uppercase tracking-widest text-zinc-400">
            Recent Meeting Archive
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {pastMeetings.slice(0, 6).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSummaryResult(m)}
                className="text-left p-3 rounded-xl bg-black/50 hover:bg-white/[0.05] border border-white/10 transition cursor-pointer"
              >
                <p className="text-xs font-semibold text-white truncate">{m.title}</p>
                <p className="text-[11px] text-zinc-400 line-clamp-2 mt-1">
                  {m.summary}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
