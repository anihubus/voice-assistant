import crypto from "crypto";
import { getEnvConfig } from "./env";
import { getGoogleTokens, saveGoogleTokens } from "./db";
import type {
  CalendarEventDraft,
  CalendarEventItem,
  CalendarFreeSlot,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "@/types/sally";

export const GOOGLE_BASE_SCOPES = ["openid", "email", "profile"];
export const YOUTUBE_READONLY_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
export const CALENDAR_READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
export const CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";

export function getScopesForMode(
  mode: "standard" | "readonly" | "calendar_write"
): string[] {
  if (mode === "readonly") {
    return [...GOOGLE_BASE_SCOPES, YOUTUBE_READONLY_SCOPE, CALENDAR_READONLY_SCOPE];
  }
  if (mode === "calendar_write") {
    return [
      ...GOOGLE_BASE_SCOPES,
      YOUTUBE_READONLY_SCOPE,
      CALENDAR_READONLY_SCOPE,
      CALENDAR_EVENTS_SCOPE,
    ];
  }
  // Standard connects YouTube strictly read-only + Calendar read & events (for confirmation-gated event creation)
  return [
    ...GOOGLE_BASE_SCOPES,
    YOUTUBE_READONLY_SCOPE,
    CALENDAR_READONLY_SCOPE,
    CALENDAR_EVENTS_SCOPE,
  ];
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function buildGoogleAuthUrl(params: {
  state: string;
  codeChallenge: string;
  scopeMode: "standard" | "readonly" | "calendar_write";
}): string {
  const cfg = getEnvConfig();
  if (!cfg.googleClientId || !cfg.googleClientSecret) {
    throw new Error("Google OAuth client credentials are not configured.");
  }
  const scopes = getScopesForMode(params.scopeMode);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", cfg.googleClientId);
  url.searchParams.set("redirect_uri", cfg.googleRedirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", scopes.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
  id_token?: string;
}

export async function exchangeCodeForGoogleTokens(
  code: string,
  codeVerifier: string
): Promise<GoogleTokenResponse> {
  const cfg = getEnvConfig();
  const body = new URLSearchParams({
    code,
    client_id: cfg.googleClientId,
    client_secret: cfg.googleClientSecret,
    redirect_uri: cfg.googleRedirectUri,
    grant_type: "authorization_code",
    code_verifier: codeVerifier,
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google token exchange failed (${res.status}): ${errText}`);
  }
  return (await res.json()) as GoogleTokenResponse;
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<{
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Google user profile (${res.status}).`);
  }
  return res.json();
}

export async function getValidGoogleAccessToken(userId: string): Promise<{
  accessToken: string;
  scope: string;
}> {
  const stored = await getGoogleTokens(userId);
  if (!stored) {
    throw new Error("GOOGLE_NOT_CONNECTED");
  }

  const nowMs = Date.now();
  if (stored.expiresAt > nowMs + 60_000) {
    return { accessToken: stored.accessToken, scope: stored.scope };
  }

  if (!stored.refreshToken) {
    throw new Error("GOOGLE_REAUTH_REQUIRED");
  }

  const cfg = getEnvConfig();
  const body = new URLSearchParams({
    client_id: cfg.googleClientId,
    client_secret: cfg.googleClientSecret,
    refresh_token: stored.refreshToken,
    grant_type: "refresh_token",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!res.ok) {
    throw new Error("GOOGLE_REAUTH_REQUIRED");
  }

  const refreshed = (await res.json()) as GoogleTokenResponse;
  const nextScope = refreshed.scope || stored.scope;
  const nextExpiresAt = Date.now() + (refreshed.expires_in ?? 3600) * 1000;

  await saveGoogleTokens({
    userId,
    accessToken: refreshed.access_token,
    refreshToken: refreshed.refresh_token ?? stored.refreshToken,
    expiresAt: nextExpiresAt,
    scope: nextScope,
  });

  return { accessToken: refreshed.access_token, scope: nextScope };
}

export async function revokeGoogleAccessToken(userId: string): Promise<void> {
  const stored = await getGoogleTokens(userId);
  if (!stored) return;
  try {
    const tokenToRevoke = stored.refreshToken || stored.accessToken;
    await fetch(
      `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`,
      { method: "POST" }
    );
  } catch {
    // Best-effort revocation
  }
}

// ---------------- YOUTUBE DATA API v3 ----------------

export interface YouTubeDashboardPayload {
  channel: YouTubeChannelStats | null;
  videos: YouTubeVideoItem[];
  comments: YouTubeCommentItem[];
  notice?: string;
}

export async function fetchYouTubeDashboardData(
  userId: string
): Promise<YouTubeDashboardPayload> {
  const { accessToken } = await getValidGoogleAccessToken(userId);

  const channelRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true",
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!channelRes.ok) {
    const text = await channelRes.text();
    throw new Error(`YouTube channel fetch failed (${channelRes.status}): ${text}`);
  }

  const channelJson = (await channelRes.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { high?: { url?: string }; default?: { url?: string } };
      };
      statistics?: {
        subscriberCount?: string;
        viewCount?: string;
        videoCount?: string;
        hiddenSubscriberCount?: boolean;
      };
      contentDetails?: {
        relatedPlaylists?: { uploads?: string };
      };
    }>;
  };

  const ch = channelJson.items?.[0];
  if (!ch) {
    return {
      channel: null,
      videos: [],
      comments: [],
      notice: "No YouTube channel found on this Google account.",
    };
  }

  const channel: YouTubeChannelStats = {
    channelId: ch.id,
    title: ch.snippet?.title ?? "My YouTube Channel",
    customUrl: ch.snippet?.customUrl,
    thumbnailUrl:
      ch.snippet?.thumbnails?.high?.url ?? ch.snippet?.thumbnails?.default?.url,
    subscriberCount: Number(ch.statistics?.subscriberCount ?? 0),
    viewCount: Number(ch.statistics?.viewCount ?? 0),
    videoCount: Number(ch.statistics?.videoCount ?? 0),
    hiddenSubscriberCount: Boolean(ch.statistics?.hiddenSubscriberCount),
  };

  const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads;
  let videos: YouTubeVideoItem[] = [];

  if (uploadsPlaylistId) {
    const playlistRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails,snippet&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=8`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (playlistRes.ok) {
      const playlistJson = (await playlistRes.json()) as {
        items?: Array<{ contentDetails?: { videoId?: string } }>;
      };
      const videoIds = (playlistJson.items ?? [])
        .map((i) => i.contentDetails?.videoId)
        .filter((v): v is string => Boolean(v));

      if (videoIds.length > 0) {
        const videosRes = await fetch(
          `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${encodeURIComponent(videoIds.join(","))}`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (videosRes.ok) {
          const videosJson = (await videosRes.json()) as {
            items?: Array<{
              id: string;
              snippet?: {
                title?: string;
                description?: string;
                publishedAt?: string;
                thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
              };
              statistics?: {
                viewCount?: string;
                likeCount?: string;
                commentCount?: string;
              };
              contentDetails?: { duration?: string };
            }>;
          };
          videos = (videosJson.items ?? []).map((v) => ({
            id: v.id,
            title: v.snippet?.title ?? "Untitled Video",
            description: v.snippet?.description ?? "",
            publishedAt: v.snippet?.publishedAt ?? new Date().toISOString(),
            thumbnailUrl:
              v.snippet?.thumbnails?.medium?.url ?? v.snippet?.thumbnails?.default?.url,
            viewCount: Number(v.statistics?.viewCount ?? 0),
            likeCount: Number(v.statistics?.likeCount ?? 0),
            commentCount: Number(v.statistics?.commentCount ?? 0),
            duration: v.contentDetails?.duration,
          }));
        }
      }
    }
  }

  let comments: YouTubeCommentItem[] = [];
  const videoTitleMap = new Map(videos.map((v) => [v.id, v.title]));

  try {
    const threadsRes = await fetch(
      `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&allThreadsRelatedToChannelId=${encodeURIComponent(ch.id)}&order=relevance&maxResults=10`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (threadsRes.ok) {
      const threadsJson = (await threadsRes.json()) as {
        items?: Array<{
          id: string;
          snippet?: {
            videoId?: string;
            topLevelComment?: {
              snippet?: {
                authorDisplayName?: string;
                authorProfileImageUrl?: string;
                textOriginal?: string;
                textDisplay?: string;
                likeCount?: number;
                publishedAt?: string;
              };
            };
          };
        }>;
      };
      comments = (threadsJson.items ?? []).map((t) => {
        const s = t.snippet?.topLevelComment?.snippet;
        const vid = t.snippet?.videoId ?? "";
        return {
          id: t.id,
          videoId: vid,
          videoTitle: videoTitleMap.get(vid),
          authorName: s?.authorDisplayName ?? "Viewer",
          authorProfileImageUrl: s?.authorProfileImageUrl,
          textDisplay: s?.textOriginal || s?.textDisplay || "",
          likeCount: Number(s?.likeCount ?? 0),
          publishedAt: s?.publishedAt ?? new Date().toISOString(),
        };
      });
    }
  } catch {
    // Comments may be disabled on some videos/channels
  }

  if (comments.length === 0 && videos.length > 0) {
    try {
      const topVideo = videos[0];
      const vThreadsRes = await fetch(
        `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${encodeURIComponent(topVideo.id)}&order=relevance&maxResults=8`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (vThreadsRes.ok) {
        const vThreadsJson = (await vThreadsRes.json()) as {
          items?: Array<{
            id: string;
            snippet?: {
              topLevelComment?: {
                snippet?: {
                  authorDisplayName?: string;
                  authorProfileImageUrl?: string;
                  textOriginal?: string;
                  textDisplay?: string;
                  likeCount?: number;
                  publishedAt?: string;
                };
              };
            };
          }>;
        };
        comments = (vThreadsJson.items ?? []).map((t) => {
          const s = t.snippet?.topLevelComment?.snippet;
          return {
            id: t.id,
            videoId: topVideo.id,
            videoTitle: topVideo.title,
            authorName: s?.authorDisplayName ?? "Viewer",
            authorProfileImageUrl: s?.authorProfileImageUrl,
            textDisplay: s?.textOriginal || s?.textDisplay || "",
            likeCount: Number(s?.likeCount ?? 0),
            publishedAt: s?.publishedAt ?? new Date().toISOString(),
          };
        });
      }
    } catch {
      // Ignore if comments disabled
    }
  }

  return { channel, videos, comments };
}

// ---------------- GOOGLE CALENDAR API ----------------

function getDayBoundsInTimeZone(timeZone: string): {
  todayStart: Date;
  todayEnd: Date;
  weekEnd: Date;
} {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const datePart = formatter.format(now); // YYYY-MM-DD

  // Determine offset of timeZone vs UTC
  const utcDate = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
  const tzDate = new Date(now.toLocaleString("en-US", { timeZone }));
  const offsetMs = tzDate.getTime() - utcDate.getTime();

  const midnightLocalAsUtc = new Date(`${datePart}T00:00:00.000Z`);
  const todayStart = new Date(midnightLocalAsUtc.getTime() - offsetMs);
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000 - 1);
  const weekEnd = new Date(todayStart.getTime() + 7 * 24 * 60 * 60 * 1000);
  return { todayStart, todayEnd, weekEnd };
}

function computeFreeSlotsForToday(
  todayEvents: CalendarEventItem[],
  todayStart: Date
): CalendarFreeSlot[] {
  // Working window: 08:00 to 21:00 relative to todayStart
  const windowStart = Math.max(Date.now(), todayStart.getTime() + 8 * 3600_000);
  const windowEnd = todayStart.getTime() + 21 * 3600_000;
  if (windowStart >= windowEnd) return [];

  const busy = todayEvents
    .filter((ev) => !ev.isAllDay)
    .map((ev) => ({
      start: new Date(ev.start).getTime(),
      end: new Date(ev.end).getTime(),
    }))
    .filter((b) => !Number.isNaN(b.start) && !Number.isNaN(b.end) && b.end > windowStart && b.start < windowEnd)
    .sort((a, b) => a.start - b.start);

  const slots: CalendarFreeSlot[] = [];
  let cursor = windowStart;

  for (const block of busy) {
    if (block.start > cursor) {
      const gapMins = Math.floor((block.start - cursor) / 60_000);
      if (gapMins >= 30) {
        slots.push({
          start: new Date(cursor).toISOString(),
          end: new Date(block.start).toISOString(),
          durationMinutes: gapMins,
        });
      }
    }
    cursor = Math.max(cursor, block.end);
  }

  if (windowEnd > cursor) {
    const gapMins = Math.floor((windowEnd - cursor) / 60_000);
    if (gapMins >= 30) {
      slots.push({
        start: new Date(cursor).toISOString(),
        end: new Date(windowEnd).toISOString(),
        durationMinutes: gapMins,
      });
    }
  }

  return slots;
}

export interface CalendarOverviewPayload {
  todayEvents: CalendarEventItem[];
  upcomingEvents: CalendarEventItem[];
  freeSlots: CalendarFreeSlot[];
  canCreateEvents: boolean;
}

export async function fetchCalendarOverview(
  userId: string,
  timeZone = "Asia/Kolkata"
): Promise<CalendarOverviewPayload> {
  const { accessToken, scope } = await getValidGoogleAccessToken(userId);
  const { todayStart, todayEnd, weekEnd } = getDayBoundsInTimeZone(timeZone);

  const url = new URL(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events"
  );
  url.searchParams.set("timeMin", todayStart.toISOString());
  url.searchParams.set("timeMax", weekEnd.toISOString());
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "40");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Calendar fetch failed (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      location?: string;
      htmlLink?: string;
      status?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };

  const allEvents: CalendarEventItem[] = (json.items ?? [])
    .filter((item) => item.status !== "cancelled")
    .map((item) => {
      const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
      return {
        id: item.id,
        summary: item.summary || "(Untitled Event)",
        description: item.description,
        location: item.location,
        htmlLink: item.htmlLink,
        status: item.status,
        isAllDay,
        start: item.start?.dateTime || item.start?.date || "",
        end: item.end?.dateTime || item.end?.date || "",
      };
    });

  const todayEvents = allEvents.filter((ev) => {
    const startMs = new Date(ev.start).getTime();
    return startMs >= todayStart.getTime() && startMs <= todayEnd.getTime();
  });

  const upcomingEvents = allEvents.filter((ev) => {
    const startMs = new Date(ev.start).getTime();
    return startMs > todayEnd.getTime();
  });

  const freeSlots = computeFreeSlotsForToday(todayEvents, todayStart);
  const canCreateEvents = scope.includes(CALENDAR_EVENTS_SCOPE);

  return {
    todayEvents,
    upcomingEvents,
    freeSlots,
    canCreateEvents,
  };
}

export async function createGoogleCalendarEvent(
  userId: string,
  draft: CalendarEventDraft
): Promise<CalendarEventItem> {
  const { accessToken, scope } = await getValidGoogleAccessToken(userId);
  if (!scope.includes(CALENDAR_EVENTS_SCOPE)) {
    throw new Error("CALENDAR_WRITE_SCOPE_REQUIRED");
  }

  const payload = {
    summary: draft.summary,
    description: draft.description || undefined,
    location: draft.location || undefined,
    start: {
      dateTime: draft.startIso,
      timeZone: draft.timeZone || "Asia/Kolkata",
    },
    end: {
      dateTime: draft.endIso,
      timeZone: draft.timeZone || "Asia/Kolkata",
    },
  };

  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Calendar event creation failed (${res.status}): ${text}`);
  }

  const created = (await res.json()) as {
    id: string;
    summary?: string;
    description?: string;
    location?: string;
    htmlLink?: string;
    status?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  };

  return {
    id: created.id,
    summary: created.summary || draft.summary,
    description: created.description,
    location: created.location,
    htmlLink: created.htmlLink,
    status: created.status,
    isAllDay: false,
    start: created.start?.dateTime || draft.startIso,
    end: created.end?.dateTime || draft.endIso,
  };
}

