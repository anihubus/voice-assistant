export type SallyState = "idle" | "listening" | "thinking" | "speaking";

export type MemoryCategory =
  | "personal"
  | "interests"
  | "goals"
  | "projects"
  | "people"
  | "preferences"
  | "general";

export interface MemoryItem {
  id: string;
  userId: string;
  content: string;
  category: MemoryCategory;
  importance: number; // 1-5
  source: "auto" | "manual" | "meeting";
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
  meta?: {
    memoriesSaved?: string[];
    calendarDraft?: CalendarEventDraft;
    youtubeAction?: string;
    language?: "en" | "hinglish";
  };
}

export interface CalendarEventDraft {
  summary: string;
  description?: string;
  startIso: string;
  endIso: string;
  location?: string;
  timeZone?: string;
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  start: string;
  end: string;
  isAllDay: boolean;
  location?: string;
  htmlLink?: string;
  status?: string;
}

export interface CalendarFreeSlot {
  start: string;
  end: string;
  durationMinutes: number;
}

export interface YouTubeChannelStats {
  channelId: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  hiddenSubscriberCount: boolean;
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  description: string;
  publishedAt: string;
  thumbnailUrl?: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  duration?: string;
}

export interface YouTubeCommentItem {
  id: string;
  videoId: string;
  videoTitle?: string;
  authorName: string;
  authorProfileImageUrl?: string;
  textDisplay: string;
  likeCount: number;
  publishedAt: string;
}

export interface MeetingActionItem {
  task: string;
  owner: string;
  due?: string;
}

export interface MeetingSummaryData {
  id?: string;
  title: string;
  transcript: string;
  keyPoints: string[];
  summary: string;
  decisions: string[];
  actionItems: MeetingActionItem[];
  memoryCandidates: string[];
  savedToMemory?: boolean;
  createdAt: string;
}

export interface WatchlistItem {
  id: string;
  symbol: string;
  name: string;
  createdAt: string;
}

export interface UserProfile {
  id: string;
  email: string | null;
  name: string;
  picture: string | null;
  googleConnected: boolean;
  googleScopes: string[];
  authMode: "google" | "local";
}

export interface UserSettings {
  wakePhraseEnabled: boolean;
  autoSpeak: boolean;
  voiceLanguage: "en-IN" | "en-US";
  bossName: string;
  timeZone: string;
}

export interface MorningBriefData {
  generatedAt: string;
  calendar: {
    connected: boolean;
    events: CalendarEventItem[];
    error?: string;
  };
  youtube: {
    connected: boolean;
    channel: YouTubeChannelStats | null;
    recentVideos: YouTubeVideoItem[];
    error?: string;
  };
  market: {
    summary: string;
    highlights: string[];
    watchlistUpdates: string[];
    sources: { title: string; uri: string }[];
    disclaimer: string;
    unavailableNotice?: string;
  };
}

