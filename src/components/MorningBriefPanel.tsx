"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Sunrise,
  TrendingUp,
  X,
  Youtube,
} from "lucide-react";
import type { MorningBriefData, WatchlistItem } from "@/types/sally";

interface MorningBriefPanelProps {
  timeZone: string;
}

export function MorningBriefPanel({ timeZone }: MorningBriefPanelProps) {
  const [brief, setBrief] = useState<MorningBriefData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [newSymbol, setNewSymbol] = useState("");
  const [newName, setNewName] = useState("");
  const [updatingWatchlist, setUpdatingWatchlist] = useState(false);

  const loadWatchlist = useCallback(async () => {
    try {
      const res = await fetch("/api/watchlist");
      if (res.ok) {
        const data = await res.json();
        setWatchlist(data.items ?? []);
      }
    } catch {
      // Ignore
    }
  }, []);

  const generateBrief = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/morning-brief?timeZone=${encodeURIComponent(timeZone)}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to compile Morning Brief.");
      } else {
        setBrief(data);
      }
    } catch {
      setError("Network error while compiling Morning Brief.");
    } finally {
      setLoading(false);
    }
  }, [timeZone]);

  useEffect(() => {
    let active = true;
    fetch("/api/watchlist")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.items) {
          setWatchlist(data.items);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleAddWatchlist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSymbol.trim()) return;
    setUpdatingWatchlist(true);
    try {
      const res = await fetch("/api/watchlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: newSymbol.trim(),
          name: newName.trim() || newSymbol.trim().toUpperCase(),
        }),
      });
      if (res.ok) {
        setNewSymbol("");
        setNewName("");
        await loadWatchlist();
      }
    } finally {
      setUpdatingWatchlist(false);
    }
  };

  const handleRemoveWatchlist = async (id: string) => {
    await fetch(`/api/watchlist?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await loadWatchlist();
  };

  return (
    <div className="w-full max-w-5xl mx-auto space-y-4">
      {/* Top Action Header */}
      <div className="glass-panel rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#ff3046]/20 border border-[#ff3046]/45 flex items-center justify-center shrink-0">
            <Sunrise className="w-5 h-5 text-[#ff3046]" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold tracking-wider text-white">
              MORNING BRIEF
            </h2>
            <p className="text-xs text-zinc-400">
              One-tap Calendar, YouTube Studio &amp; Google-grounded Market Intelligence
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={generateBrief}
          className="h-11 px-5 rounded-xl bg-[#ff3046] hover:bg-[#ff495d] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(255,48,70,0.45)] cursor-pointer transition disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          <span>{brief ? "Refresh Morning Brief" : "Launch Morning Brief"}</span>
        </button>
      </div>

      {/* Mandatory Financial Disclaimer */}
      <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-2.5 flex items-center gap-2.5 text-xs text-amber-200">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="font-semibold">General info, not investment advice.</span>
        <span className="text-amber-200/80">
          Market data is fetched via Gemini Google Search grounding; unavailable or delayed quotes are explicitly noted.
        </span>
      </div>

      {/* Editable Watchlist */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono text-xs uppercase tracking-widest text-[#00e5ff]">
            Your Stock Watchlist
          </h3>
          <form onSubmit={handleAddWatchlist} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              placeholder="Ticker (e.g. AAPL, TCS.NS)"
              className="h-9 w-36 rounded-lg bg-black/70 border border-white/15 px-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#00e5ff] focus:outline-none"
            />
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Company name (optional)"
              className="h-9 w-40 rounded-lg bg-black/70 border border-white/15 px-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#00e5ff] focus:outline-none"
            />
            <button
              type="submit"
              disabled={updatingWatchlist || !newSymbol.trim()}
              className="h-9 px-3 rounded-lg bg-[#00e5ff] text-black text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </form>
        </div>

        <div className="flex flex-wrap gap-2">
          {watchlist.map((item) => (
            <span
              key={item.id}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.05] border border-white/15 text-xs"
            >
              <span className="font-mono font-semibold text-white">{item.symbol}</span>
              <span className="text-zinc-400">{item.name}</span>
              <button
                type="button"
                onClick={() => handleRemoveWatchlist(item.id)}
                aria-label={`Remove ${item.symbol}`}
                className="text-zinc-500 hover:text-[#ff3046] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[#ff3046]/15 border border-[#ff3046]/40 px-4 py-3 text-xs text-[#ff9aa6]">
          {error}
        </div>
      )}

      {brief && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Calendar Card */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#00e5ff]">
              <Calendar className="w-4 h-4" />
              <span>Today&apos;s Schedule</span>
            </div>
            {brief.calendar.error ? (
              <p className="text-xs text-zinc-400">{brief.calendar.error}</p>
            ) : brief.calendar.events.length === 0 ? (
              <p className="text-xs text-zinc-400">No upcoming meetings on your calendar.</p>
            ) : (
              <div className="space-y-2">
                {brief.calendar.events.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-2.5 rounded-xl bg-black/50 border border-white/10"
                  >
                    <p className="text-xs font-semibold text-white">{ev.summary}</p>
                    <p className="font-mono text-[11px] text-zinc-400 mt-0.5">
                      {new Date(ev.start).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* YouTube Card */}
          <div className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#ff3046]">
              <Youtube className="w-4 h-4" />
              <span>YouTube Snapshot</span>
            </div>
            {brief.youtube.error ? (
              <p className="text-xs text-zinc-400">{brief.youtube.error}</p>
            ) : !brief.youtube.channel ? (
              <p className="text-xs text-zinc-400">No YouTube channel connected.</p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-xl bg-black/50 border border-white/10">
                    <p className="font-mono text-base font-bold text-[#ff3046]">
                      {brief.youtube.channel.subscriberCount.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-zinc-400">Subscribers</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-black/50 border border-white/10">
                    <p className="font-mono text-base font-bold text-[#00e5ff]">
                      {brief.youtube.channel.viewCount.toLocaleString()}
                    </p>
                    <p className="text-[11px] text-zinc-400">Total Views</p>
                  </div>
                </div>
                {brief.youtube.recentVideos.map((v) => (
                  <div
                    key={v.id}
                    className="p-2.5 rounded-xl bg-black/50 border border-white/10"
                  >
                    <p className="text-xs font-medium text-white line-clamp-1">
                      {v.title}
                    </p>
                    <p className="font-mono text-[11px] text-zinc-400 mt-0.5">
                      {v.viewCount.toLocaleString()} views · {v.likeCount.toLocaleString()} likes
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Stock Market & News Brief */}
          <div className="glass-panel rounded-2xl p-4 space-y-3 lg:col-span-1">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <TrendingUp className="w-4 h-4" />
                <span>Market &amp; Watchlist Brief</span>
              </div>
              <span className="font-mono text-[10px] text-amber-300">
                {brief.market.disclaimer}
              </span>
            </div>

            {brief.market.unavailableNotice && (
              <p className="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2">
                {brief.market.unavailableNotice}
              </p>
            )}

            <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">
              {brief.market.summary}
            </p>

            {brief.market.highlights.length > 0 && (
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-widest text-zinc-400">
                  Key Developments
                </p>
                <ul className="space-y-1 text-xs text-zinc-300 list-disc list-inside">
                  {brief.market.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            )}

            {brief.market.watchlistUpdates.length > 0 && (
              <div className="space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-widest text-[#00e5ff]">
                  Watchlist Radar
                </p>
                <ul className="space-y-1 text-xs text-zinc-300 list-disc list-inside">
                  {brief.market.watchlistUpdates.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {brief.market.sources.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1">
                <p className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                  Grounded Sources
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {brief.market.sources.map((s, i) => (
                    <a
                      key={i}
                      href={s.uri}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-white/5 hover:bg-white/10 text-[#00e5ff]"
                    >
                      <span className="truncate max-w-[140px]">{s.title}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
