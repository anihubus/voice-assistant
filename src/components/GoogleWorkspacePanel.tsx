"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  Clock,
  ExternalLink,
  Lightbulb,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Video,
  Youtube,
} from "lucide-react";
import type {
  CalendarEventItem,
  CalendarFreeSlot,
  UserProfile,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "@/types/sally";

interface GoogleWorkspacePanelProps {
  user: UserProfile | null;
  googleOAuthConfigured: boolean;
  timeZone: string;
}

export function GoogleWorkspacePanel({
  user,
  googleOAuthConfigured,
  timeZone,
}: GoogleWorkspacePanelProps) {
  const [subTab, setSubTab] = useState<"youtube" | "calendar">("youtube");

  // YouTube state
  const [ytLoading, setYtLoading] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [channel, setChannel] = useState<YouTubeChannelStats | null>(null);
  const [videos, setVideos] = useState<YouTubeVideoItem[]>([]);
  const [comments, setComments] = useState<YouTubeCommentItem[]>([]);
  const [ytNotice, setYtNotice] = useState<string | null>(null);

  // YouTube AI assist state
  const [aiBusy, setAiBusy] = useState(false);
  const [topicHint, setTopicHint] = useState("");
  const [aiResult, setAiResult] = useState<{
    heading: string;
    resultText: string;
    items: string[];
  } | null>(null);

  // Calendar state
  const [calLoading, setCalLoading] = useState(false);
  const [calError, setCalError] = useState<string | null>(null);
  const [todayEvents, setTodayEvents] = useState<CalendarEventItem[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<CalendarEventItem[]>([]);
  const [freeSlots, setFreeSlots] = useState<CalendarFreeSlot[]>([]);
  const [canCreateEvents, setCanCreateEvents] = useState(false);

  // Quick calendar event form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [eventStartTime, setEventStartTime] = useState("16:00");
  const [eventDurationMins, setEventDurationMins] = useState(45);
  const [eventLocation, setEventLocation] = useState("");
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [creatingEvent, setCreatingEvent] = useState(false);
  const [createStatus, setCreateStatus] = useState<string | null>(null);

  const applyYouTubePayload = useCallback((data: Record<string, unknown>) => {
    if (data.error) {
      setYtError(String(data.error));
    } else {
      setYtError(null);
      setChannel((data.channel as YouTubeChannelStats) ?? null);
      setVideos((data.videos as YouTubeVideoItem[]) ?? []);
      setComments((data.comments as YouTubeCommentItem[]) ?? []);
      setYtNotice((data.notice as string) ?? null);
    }
  }, []);

  const applyCalendarPayload = useCallback((data: Record<string, unknown>) => {
    if (data.error) {
      setCalError(String(data.error));
    } else {
      setCalError(null);
      setTodayEvents((data.todayEvents as CalendarEventItem[]) ?? []);
      setUpcomingEvents((data.upcomingEvents as CalendarEventItem[]) ?? []);
      setFreeSlots((data.freeSlots as CalendarFreeSlot[]) ?? []);
      setCanCreateEvents(Boolean(data.canCreateEvents));
    }
  }, []);

  const loadYouTube = useCallback(async () => {
    if (!user?.googleConnected) return;
    setYtLoading(true);
    setYtError(null);
    try {
      const res = await fetch("/api/youtube");
      const data = await res.json();
      if (!res.ok) {
        setYtError(data.error || "Unable to load YouTube analytics.");
      } else {
        applyYouTubePayload(data);
      }
    } catch {
      setYtError("Network error while loading YouTube data.");
    } finally {
      setYtLoading(false);
    }
  }, [applyYouTubePayload, user?.googleConnected]);

  const loadCalendar = useCallback(async () => {
    if (!user?.googleConnected) return;
    setCalLoading(true);
    setCalError(null);
    try {
      const res = await fetch(
        `/api/calendar?timeZone=${encodeURIComponent(timeZone)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setCalError(data.error || "Unable to load Google Calendar.");
      } else {
        applyCalendarPayload(data);
      }
    } catch {
      setCalError("Network error while loading Calendar.");
    } finally {
      setCalLoading(false);
    }
  }, [applyCalendarPayload, timeZone, user?.googleConnected]);

  useEffect(() => {
    if (!user?.googleConnected) return;
    let active = true;
    fetch("/api/youtube")
      .then((r) => r.json())
      .then((d) => {
        if (active) applyYouTubePayload(d);
      })
      .catch(() => {
        if (active) setYtError("Network error while loading YouTube data.");
      });

    fetch(`/api/calendar?timeZone=${encodeURIComponent(timeZone)}`)
      .then((r) => r.json())
      .then((d) => {
        if (active) applyCalendarPayload(d);
      })
      .catch(() => {
        if (active) setCalError("Network error while loading Calendar.");
      });

    return () => {
      active = false;
    };
  }, [applyCalendarPayload, applyYouTubePayload, timeZone, user?.googleConnected]);

  const runYouTubeAi = async (
    action: "ideas" | "titles" | "reply_draft",
    comment?: YouTubeCommentItem
  ) => {
    setAiBusy(true);
    try {
      const res = await fetch("/api/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          topicHint: topicHint.trim() || undefined,
          commentText: comment?.textDisplay,
          commentAuthor: comment?.authorName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setYtError(data.error || "Failed to generate YouTube suggestions.");
      } else {
        const heading =
          action === "ideas"
            ? "New Video Ideas"
            : action === "titles"
              ? "High-CTR Video Titles"
              : `Draft Replies to ${comment?.authorName ?? "Viewer"} (Read-Only Draft)`;
        setAiResult({
          heading,
          resultText: data.resultText,
          items: data.items ?? [],
        });
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handleConfirmCreateEvent = async () => {
    if (!eventTitle.trim()) return;
    setCreatingEvent(true);
    setCreateStatus(null);
    try {
      const startLocal = new Date(`${eventDate}T${eventStartTime}:00`);
      const endLocal = new Date(
        startLocal.getTime() + eventDurationMins * 60_000
      );
      const res = await fetch("/api/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmed: true,
          summary: eventTitle.trim(),
          location: eventLocation.trim() || undefined,
          startIso: startLocal.toISOString(),
          endIso: endLocal.toISOString(),
          timeZone,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateStatus(data.error || "Failed to save event.");
      } else {
        setCreateStatus("Event confirmed and saved to Google Calendar.");
        setEventTitle("");
        setEventLocation("");
        setAwaitingConfirm(false);
        setShowCreateForm(false);
        await loadCalendar();
      }
    } finally {
      setCreatingEvent(false);
    }
  };

  if (!user?.googleConnected) {
    return (
      <div className="w-full max-w-4xl mx-auto glass-panel rounded-2xl p-6 sm:p-8 text-center space-y-5">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#ff3046]/15 border border-[#ff3046]/40 flex items-center justify-center">
          <ShieldCheck className="w-7 h-7 text-[#ff3046]" />
        </div>
        <div className="space-y-2 max-w-lg mx-auto">
          <h2 className="font-display text-lg sm:text-xl font-semibold tracking-wider text-white">
            CONNECT GOOGLE INTEGRATIONS
          </h2>
          <p className="text-sm text-zinc-400">
            Link your Google account so SALLY can read your YouTube channel analytics &amp; comments (strictly read-only) and manage your Google Calendar schedule with confirmation.
          </p>
        </div>

        {!googleOAuthConfigured && (
          <div className="max-w-lg mx-auto rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-xs text-amber-200">
            Google OAuth credentials (<code>GOOGLE_CLIENT_ID</code> &amp;{" "}
            <code>GOOGLE_CLIENT_SECRET</code>) are not configured in{" "}
            <code>.env.local</code> yet. Add them and restart the server to sign in.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3">
          <a
            href="/api/auth/google?mode=standard"
            className="px-5 py-3 rounded-xl bg-[#ff3046] hover:bg-[#ff495d] text-white text-sm font-semibold shadow-[0_0_24px_rgba(255,48,70,0.45)] transition"
          >
            Connect Google (YouTube + Calendar)
          </a>
          <a
            href="/api/auth/google?mode=readonly"
            className="px-5 py-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-zinc-200 text-sm font-medium transition"
          >
            Connect Read-Only First
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-5xl mx-auto space-y-4">
      {/* Switcher + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 glass-panel p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab("youtube")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer ${
              subTab === "youtube"
                ? "bg-[#ff3046] text-white shadow"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Youtube className="w-4 h-4" />
            <span>YouTube Studio</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("calendar")}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer ${
              subTab === "calendar"
                ? "bg-[#00e5ff] text-black font-semibold shadow"
                : "text-zinc-400 hover:text-white"
            }`}
          >
            <Calendar className="w-4 h-4" />
            <span>Google Calendar</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => (subTab === "youtube" ? loadYouTube() : loadCalendar())}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl glass-panel text-xs text-zinc-300 hover:text-white transition cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              (subTab === "youtube" ? ytLoading : calLoading) ? "animate-spin" : ""
            }`}
          />
          <span>Sync Live Data</span>
        </button>
      </div>

      {/* YOUTUBE DASHBOARD */}
      {subTab === "youtube" && (
        <div className="space-y-4">
          {ytError && (
            <div className="rounded-xl bg-[#ff3046]/15 border border-[#ff3046]/40 px-4 py-3 text-xs text-[#ff9aa6]">
              {ytError}
            </div>
          )}
          {ytNotice && (
            <div className="rounded-xl bg-white/5 border border-white/10 px-4 py-3 text-xs text-zinc-300">
              {ytNotice}
            </div>
          )}

          {channel && (
            <div className="glass-panel rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                {channel.thumbnailUrl && (
                  <img
                    src={channel.thumbnailUrl}
                    alt={channel.title}
                    className="w-14 h-14 rounded-2xl object-cover border border-white/15"
                  />
                )}
                <div>
                  <h3 className="text-base sm:text-lg font-semibold text-white">
                    {channel.title}
                  </h3>
                  <p className="text-xs text-zinc-400 font-mono">
                    {channel.customUrl || channel.channelId} · Read-Only Access
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 sm:gap-5">
                <div className="px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-center">
                  <p className="font-mono text-base sm:text-lg font-bold text-[#ff3046]">
                    {channel.hiddenSubscriberCount
                      ? "Hidden"
                      : channel.subscriberCount.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-zinc-400">Subscribers</p>
                </div>
                <div className="px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-center">
                  <p className="font-mono text-base sm:text-lg font-bold text-[#00e5ff]">
                    {channel.viewCount.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-zinc-400">Total Views</p>
                </div>
                <div className="px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-center">
                  <p className="font-mono text-base sm:text-lg font-bold text-white">
                    {channel.videoCount.toLocaleString()}
                  </p>
                  <p className="text-[11px] text-zinc-400">Videos</p>
                </div>
              </div>
            </div>
          )}

          {/* SALLY YouTube AI Strategy Bar */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#00e5ff]">
                <Sparkles className="w-4 h-4" />
                <span>SALLY Creator Co-Pilot (Never auto-publishes)</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={topicHint}
                onChange={(e) => setTopicHint(e.target.value)}
                placeholder="Optional topic or angle (e.g. AI Agents, Tech Review)..."
                className="flex-1 min-w-[200px] h-10 rounded-xl bg-black/60 border border-white/15 px-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#00e5ff] focus:outline-none"
              />
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => runYouTubeAi("ideas")}
                className="flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#ff3046]/20 hover:bg-[#ff3046]/35 border border-[#ff3046]/40 text-xs font-medium text-white transition cursor-pointer disabled:opacity-50"
              >
                <Lightbulb className="w-3.5 h-3.5 text-[#ff3046]" />
                <span>Video Ideas</span>
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => runYouTubeAi("titles")}
                className="flex items-center gap-1.5 px-3.5 h-10 rounded-xl bg-[#00e5ff]/15 hover:bg-[#00e5ff]/25 border border-[#00e5ff]/40 text-xs font-medium text-[#99f4ff] transition cursor-pointer disabled:opacity-50"
              >
                <Video className="w-3.5 h-3.5 text-[#00e5ff]" />
                <span>Generate Titles</span>
              </button>
            </div>

            {aiBusy && (
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00e5ff]" />
                <span>Analyzing channel performance...</span>
              </div>
            )}

            {aiResult && !aiBusy && (
              <div className="rounded-xl bg-black/60 border border-white/10 p-3.5 space-y-2">
                <p className="text-xs font-semibold text-[#00e5ff]">
                  {aiResult.heading}
                </p>
                <p className="text-xs text-zinc-300">{aiResult.resultText}</p>
                <ul className="space-y-1.5">
                  {aiResult.items.map((item, i) => (
                    <li
                      key={i}
                      className="text-xs text-zinc-100 bg-white/[0.04] rounded-lg px-3 py-2 border border-white/5"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Videos + Top Comments Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <h4 className="font-mono text-xs uppercase tracking-widest text-zinc-400">
                Latest Uploaded Videos ({videos.length})
              </h4>
              {ytLoading ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-[#ff3046]" />
                </div>
              ) : videos.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4">No uploaded videos found.</p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {videos.map((v) => (
                    <div
                      key={v.id}
                      className="flex gap-3 p-2.5 rounded-xl bg-black/50 border border-white/10"
                    >
                      {v.thumbnailUrl && (
                        <img
                          src={v.thumbnailUrl}
                          alt={v.title}
                          className="w-24 h-14 rounded-lg object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white line-clamp-2">
                          {v.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] font-mono text-zinc-400">
                          <span>{v.viewCount.toLocaleString()} views</span>
                          <span className="flex items-center gap-1">
                            <ThumbsUp className="w-3 h-3" />
                            {v.likeCount.toLocaleString()}
                          </span>
                          <span className="flex items-center gap-1">
                            <MessageSquare className="w-3 h-3" />
                            {v.commentCount.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <h4 className="font-mono text-xs uppercase tracking-widest text-zinc-400">
                Top Recent Comments ({comments.length})
              </h4>
              {ytLoading ? (
                <div className="py-8 flex justify-center">
                  <Loader2 className="w-5 h-5 animate-spin text-[#00e5ff]" />
                </div>
              ) : comments.length === 0 ? (
                <p className="text-xs text-zinc-500 py-4">No recent comments found.</p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {comments.map((c) => (
                    <div
                      key={c.id}
                      className="p-3 rounded-xl bg-black/50 border border-white/10 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {c.authorName}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 truncate max-w-[160px]">
                          {c.videoTitle}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300 leading-relaxed">
                        {c.textDisplay}
                      </p>
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] text-zinc-500 font-mono">
                          {c.likeCount} likes
                        </span>
                        <button
                          type="button"
                          disabled={aiBusy}
                          onClick={() => runYouTubeAi("reply_draft", c)}
                          className="text-[11px] px-2.5 py-1 rounded-lg bg-white/10 hover:bg-[#00e5ff]/20 text-[#00e5ff] transition cursor-pointer"
                        >
                          Draft Reply
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CALENDAR DASHBOARD */}
      {subTab === "calendar" && (
        <div className="space-y-4">
          {calError && (
            <div className="rounded-xl bg-[#ff3046]/15 border border-[#ff3046]/40 px-4 py-3 text-xs text-[#ff9aa6]">
              {calError}
            </div>
          )}

          {createStatus && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-4 py-3 text-xs text-emerald-300">
              {createStatus}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-400">
              Time zone: <span className="font-mono text-zinc-200">{timeZone}</span>
            </p>
            <div className="flex items-center gap-2">
              {!canCreateEvents && (
                <a
                  href="/api/auth/google?mode=calendar_write"
                  className="px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-200 text-xs font-medium"
                >
                  Enable Event Creation
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowCreateForm((v) => !v);
                  setAwaitingConfirm(false);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#00e5ff] hover:bg-[#3beeff] text-black text-xs font-semibold transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Schedule Event</span>
              </button>
            </div>
          </div>

          {showCreateForm && (
            <div className="glass-panel rounded-2xl p-4 space-y-3 border border-[#00e5ff]/35">
              <h4 className="text-sm font-semibold text-white">
                New Calendar Event (Confirmation Required)
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="text"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="Event title (e.g. Project Sync)"
                  className="sm:col-span-2 h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white focus:border-[#00e5ff] focus:outline-none"
                />
                <input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white focus:border-[#00e5ff] focus:outline-none"
                />
                <input
                  type="time"
                  value={eventStartTime}
                  onChange={(e) => setEventStartTime(e.target.value)}
                  className="h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white focus:border-[#00e5ff] focus:outline-none"
                />
                <select
                  value={eventDurationMins}
                  onChange={(e) => setEventDurationMins(Number(e.target.value))}
                  className="h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white focus:border-[#00e5ff] focus:outline-none"
                >
                  <option value={15}>15 mins</option>
                  <option value={30}>30 mins</option>
                  <option value={45}>45 mins</option>
                  <option value={60}>60 mins</option>
                  <option value={90}>90 mins</option>
                </select>
                <input
                  type="text"
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  placeholder="Location / Meet link (optional)"
                  className="sm:col-span-2 h-10 rounded-xl bg-black/70 border border-white/15 px-3 text-xs text-white focus:border-[#00e5ff] focus:outline-none"
                />
              </div>

              {!awaitingConfirm ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={!eventTitle.trim()}
                    onClick={() => setAwaitingConfirm(true)}
                    className="px-4 py-2 rounded-xl bg-[#00e5ff] text-black text-xs font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Review &amp; Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="px-4 py-2 rounded-xl bg-white/10 text-zinc-300 text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="rounded-xl bg-[#00e5ff]/10 border border-[#00e5ff]/40 p-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-zinc-200">
                    Confirm saving <strong className="text-white">{eventTitle}</strong> on{" "}
                    <span className="font-mono">{eventDate}</span> at{" "}
                    <span className="font-mono">{eventStartTime}</span> ({eventDurationMins} mins)?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={creatingEvent}
                      onClick={handleConfirmCreateEvent}
                      className="px-4 py-1.5 rounded-lg bg-[#00e5ff] text-black text-xs font-semibold cursor-pointer"
                    >
                      {creatingEvent ? "Saving..." : "Confirm & Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAwaitingConfirm(false)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 text-zinc-300 text-xs cursor-pointer"
                    >
                      Back
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Today's Meetings */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <h4 className="font-mono text-xs uppercase tracking-widest text-[#ff3046]">
                Today&apos;s Agenda ({todayEvents.length})
              </h4>
              {calLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#00e5ff]" />
              ) : todayEvents.length === 0 ? (
                <p className="text-xs text-zinc-500">No events scheduled today, Boss.</p>
              ) : (
                <div className="space-y-2">
                  {todayEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-xl bg-black/50 border border-white/10 space-y-1"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-white">
                          {ev.summary}
                        </p>
                        {ev.htmlLink && (
                          <a
                            href={ev.htmlLink}
                            target="_blank"
                            rel="noreferrer"
                            className="text-zinc-400 hover:text-[#00e5ff]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-[#00e5ff]">
                        {ev.isAllDay
                          ? "All day"
                          : `${new Date(ev.start).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })} – ${new Date(ev.end).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}`}
                      </p>
                      {ev.location && (
                        <p className="text-[11px] text-zinc-400 truncate">
                          {ev.location}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Available Free Slots Today */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <h4 className="font-mono text-xs uppercase tracking-widest text-[#00e5ff]">
                Free Slots Today ({freeSlots.length})
              </h4>
              {calLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#00e5ff]" />
              ) : freeSlots.length === 0 ? (
                <p className="text-xs text-zinc-500">No 30+ min open windows left today.</p>
              ) : (
                <div className="space-y-2">
                  {freeSlots.map((slot, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-xl bg-[#00e5ff]/5 border border-[#00e5ff]/25 flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2 text-xs text-zinc-200 font-mono">
                        <Clock className="w-3.5 h-3.5 text-[#00e5ff]" />
                        <span>
                          {new Date(slot.start).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          –{" "}
                          {new Date(slot.end).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#00e5ff]">
                        {slot.durationMinutes}m
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Upcoming 7 Days */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <h4 className="font-mono text-xs uppercase tracking-widest text-zinc-400">
                Upcoming (7 Days)
              </h4>
              {calLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#00e5ff]" />
              ) : upcomingEvents.length === 0 ? (
                <p className="text-xs text-zinc-500">Calendar is clear this week.</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {upcomingEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-3 rounded-xl bg-black/50 border border-white/10 space-y-1"
                    >
                      <p className="text-xs font-semibold text-white">{ev.summary}</p>
                      <p className="font-mono text-[11px] text-zinc-400">
                        {new Date(ev.start).toLocaleDateString([], {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}{" "}
                        ·{" "}
                        {ev.isAllDay
                          ? "All day"
                          : new Date(ev.start).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
