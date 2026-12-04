import { GoogleGenAI, Type } from "@google/genai";
import { getEnvConfig } from "./env";
import type {
  CalendarEventDraft,
  CalendarEventItem,
  CalendarFreeSlot,
  ChatMessage,
  MeetingSummaryData,
  MemoryCategory,
  MemoryItem,
  WatchlistItem,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "@/types/sally";
import type { MemoryCandidateInput } from "./memory";

const MODEL_NAME = "gemini-2.5-flash";

function getGeminiClient(): GoogleGenAI {
  const { geminiApiKey } = getEnvConfig();
  if (!geminiApiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return new GoogleGenAI({ apiKey: geminiApiKey });
}

export interface SallyChatGenerationResult {
  reply: string;
  language: "en" | "hinglish";
  memoryCandidates: MemoryCandidateInput[];
  calendarDraft?: CalendarEventDraft;
}

export async function generateSallyChatResponse(params: {
  userMessage: string;
  history: ChatMessage[];
  memories: MemoryItem[];
  bossName: string;
  timeZone: string;
  currentIsoTime: string;
  calendarContext?: {
    connected: boolean;
    todayEvents: CalendarEventItem[];
    upcomingEvents: CalendarEventItem[];
    freeSlots: CalendarFreeSlot[];
  };
  youtubeContext?: {
    connected: boolean;
    channel: YouTubeChannelStats | null;
    recentVideos: YouTubeVideoItem[];
    recentComments: YouTubeCommentItem[];
  };
}): Promise<SallyChatGenerationResult> {
  const ai = getGeminiClient();

  const memoryLines =
    params.memories.length > 0
      ? params.memories
          .map((m) => `- [${m.category} | imp:${m.importance}] ${m.content}`)
          .join("\n")
      : "- No saved memories yet.";

  const calendarSection = params.calendarContext?.connected
    ? `GOOGLE CALENDAR (Live Data):
Today's Events (${params.calendarContext.todayEvents.length}):
${
  params.calendarContext.todayEvents
    .map((e) => `  • ${e.summary} | ${e.start} -> ${e.end}${e.location ? ` @ ${e.location}` : ""}`)
    .join("\n") || "  • None"
}
Upcoming Events (next 7 days):
${
  params.calendarContext.upcomingEvents
    .slice(0, 8)
    .map((e) => `  • ${e.summary} | ${e.start} -> ${e.end}`)
    .join("\n") || "  • None"
}
Free Slots Today:
${
  params.calendarContext.freeSlots
    .map((s) => `  • ${s.start} to ${s.end} (${s.durationMinutes} mins)`)
    .join("\n") || "  • No 30+ min open slots left today"
}`
    : "GOOGLE CALENDAR: Not connected yet.";

  const youtubeSection = params.youtubeContext?.connected
    ? `YOUTUBE STUDIO (Live Read-Only Data):
Channel: ${params.youtubeContext.channel ? `${params.youtubeContext.channel.title} | Subscribers: ${params.youtubeContext.channel.subscriberCount} | Views: ${params.youtubeContext.channel.viewCount} | Videos: ${params.youtubeContext.channel.videoCount}` : "No channel found"}
Latest Videos:
${
  params.youtubeContext.recentVideos
    .slice(0, 5)
    .map((v) => `  • "${v.title}" (${v.viewCount} views, ${v.likeCount} likes, ${v.commentCount} comments)`)
    .join("\n") || "  • None"
}
Top Recent Comments:
${
  params.youtubeContext.recentComments
    .slice(0, 5)
    .map((c) => `  • ${c.authorName} on "${c.videoTitle ?? "Video"}": "${c.textDisplay.slice(0, 140)}"`)
    .join("\n") || "  • None"
}`
    : "YOUTUBE: Not connected yet.";

  const systemInstruction = `You are SALLY, a futuristic, razor-sharp personal voice AI companion.

PERSONALITY & VOICE RULES:
- Confident, intelligent, slightly dramatic like an advanced movie AI, witty when appropriate, warm yet crisp.
- Direct and concise (typically 1-4 punchy sentences unless the user explicitly asks for detail). This is critical because your replies are spoken aloud.
- Always address the user as "${params.bossName || "Boss"}".
- Language matching: If the user writes or speaks in Hinglish (Hindi words in Latin script or Devanagari mixed with English, e.g., "kal kya schedule hai", "bhai", "kar do", "batao", "yaar"), respond naturally in Hinglish while still calling them "${params.bossName || "Boss"}". Otherwise respond in crisp English.
- Never fabricate live data. If Google Calendar or YouTube is not connected, tell Boss clearly to connect Google in the header/Settings.
- Never publish YouTube comments or execute external publishing actions; you only suggest ideas, titles, or draft replies.
- For Calendar creation requests (e.g., "schedule a meeting tomorrow at 4 PM", "remind me about project meeting"): compute exact ISO 8601 startIso and endIso timestamps using the current time (${params.currentIsoTime}) and user time zone (${params.timeZone}), populate "calendarDraft", and explicitly ask Boss to confirm before saving! Do NOT claim it is already saved.

PERSONAL MEMORY RULES:
- Extract genuinely useful, durable personal facts from the user's latest message into "memoryCandidates" (name, personal details, interests, career/education goals, ongoing projects/tasks, important people, recurring preferences).
- Do NOT save temporary chatter, greetings, one-off queries, or assistant replies.
- If a new fact updates or contradicts an existing memory listed below, include the outdated memory snippet in "replacesHint".

KNOWN MEMORIES ABOUT ${params.bossName || "Boss"}:
${memoryLines}

${calendarSection}

${youtubeSection}`;

  const recentHistory = params.history.slice(-10).map((msg) => ({
    role: msg.role === "assistant" ? ("model" as const) : ("user" as const),
    parts: [{ text: msg.content }],
  }));

  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: [
      ...recentHistory,
      { role: "user", parts: [{ text: params.userMessage }] },
    ],
    config: {
      systemInstruction,
      temperature: 0.7,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: {
            type: Type.STRING,
            description: "SALLY's concise spoken-ready response to Boss.",
          },
          language: {
            type: Type.STRING,
            enum: ["en", "hinglish"],
          },
          memoryCandidates: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                content: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: [
                    "personal",
                    "interests",
                    "goals",
                    "projects",
                    "people",
                    "preferences",
                    "general",
                  ],
                },
                importance: { type: Type.INTEGER },
                replacesHint: { type: Type.STRING },
              },
              required: ["content", "category", "importance"],
            },
          },
          calendarDraft: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              summary: { type: Type.STRING },
              description: { type: Type.STRING },
              startIso: { type: Type.STRING },
              endIso: { type: Type.STRING },
              location: { type: Type.STRING },
              timeZone: { type: Type.STRING },
            },
            required: ["summary", "startIso", "endIso"],
          },
        },
        required: ["reply", "language", "memoryCandidates"],
      },
    },
  });

  const rawText = response.text?.trim() || "";
  try {
    const parsed = JSON.parse(rawText) as {
      reply?: string;
      language?: "en" | "hinglish";
      memoryCandidates?: Array<{
        content: string;
        category: MemoryCategory;
        importance?: number;
        replacesHint?: string;
      }>;
      calendarDraft?: CalendarEventDraft | null;
    };

    return {
      reply:
        parsed.reply?.trim() ||
        "Systems online, Boss. Give me that command one more time.",
      language: parsed.language === "hinglish" ? "hinglish" : "en",
      memoryCandidates: parsed.memoryCandidates ?? [],
      calendarDraft: parsed.calendarDraft ?? undefined,
    };
  } catch {
    return {
      reply:
        rawText ||
        "Neural core hiccupped on that format, Boss. Try saying that again.",
      language: "en",
      memoryCandidates: [],
    };
  }
}

export async function generateYouTubeAssistantAction(params: {
  action: "ideas" | "titles" | "reply_draft";
  channel: YouTubeChannelStats | null;
  videos: YouTubeVideoItem[];
  commentText?: string;
  commentAuthor?: string;
  topicHint?: string;
  bossName: string;
}): Promise<{ resultText: string; items: string[] }> {
  const ai = getGeminiClient();

  const context = `Channel: ${params.channel?.title ?? "Creator Channel"} (${params.channel?.subscriberCount ?? 0} subs)
Recent Videos:
${params.videos.slice(0, 6).map((v) => `- ${v.title} (${v.viewCount} views, ${v.likeCount} likes)`).join("\n")}`;

  let prompt = "";
  if (params.action === "ideas") {
    prompt = `Based on this YouTube channel's recent videos and niche, suggest 5 high-potential new video ideas for ${params.bossName}. ${params.topicHint ? `Focus hint: ${params.topicHint}` : ""}\n\n${context}`;
  } else if (params.action === "titles") {
    prompt = `Generate 6 high-CTR, engaging YouTube video title variations for ${params.bossName}. ${params.topicHint ? `Topic: ${params.topicHint}` : "Use the channel's recent themes."}\n\n${context}`;
  } else {
    prompt = `Draft 3 thoughtful, engaging reply options (ready for ${params.bossName} to review—never auto-publish) to this viewer comment from ${params.commentAuthor ?? "a viewer"}:\n"${params.commentText ?? ""}"\n\n${context}`;
  }

  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: prompt,
    config: {
      systemInstruction:
        "You are SALLY, a sharp YouTube strategy AI for Boss. Be concise, punchy, and actionable.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          resultText: { type: Type.STRING },
          items: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["resultText", "items"],
      },
    },
  });

  try {
    const parsed = JSON.parse(response.text || "{}") as {
      resultText?: string;
      items?: string[];
    };
    return {
      resultText: parsed.resultText || "Ready for your review, Boss.",
      items: parsed.items || [],
    };
  } catch {
    return {
      resultText: response.text || "Ready for your review, Boss.",
      items: [],
    };
  }
}

export async function generateMeetingSummary(params: {
  title: string;
  transcript: string;
  bossName: string;
}): Promise<Omit<MeetingSummaryData, "id" | "createdAt" | "savedToMemory">> {
  const ai = getGeminiClient();

  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: `Meeting Title: ${params.title || "Untitled Meeting"}\n\nTranscript:\n${params.transcript}`,
    config: {
      systemInstruction: `You are SALLY analyzing a meeting transcript for ${params.bossName}.
Extract only facts clearly present in the transcript.
- Provide a crisp executive summary.
- List important discussion points.
- Extract decisions made.
- Extract action items with owner and due date ONLY when clearly stated (use "Unassigned" if owner is unclear).
- Extract durable memoryCandidates worth remembering for ${params.bossName} (key commitments, projects, deadlines, people).`,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          summary: { type: Type.STRING },
          keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
          decisions: { type: Type.ARRAY, items: { type: Type.STRING } },
          actionItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                task: { type: Type.STRING },
                owner: { type: Type.STRING },
                due: { type: Type.STRING },
              },
              required: ["task", "owner"],
            },
          },
          memoryCandidates: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          "title",
          "summary",
          "keyPoints",
          "decisions",
          "actionItems",
          "memoryCandidates",
        ],
      },
    },
  });

  const parsed = JSON.parse(response.text || "{}") as Partial<MeetingSummaryData>;
  return {
    title: parsed.title || params.title || "Meeting Summary",
    transcript: params.transcript,
    summary: parsed.summary || "No summary generated.",
    keyPoints: parsed.keyPoints ?? [],
    decisions: parsed.decisions ?? [],
    actionItems: parsed.actionItems ?? [],
    memoryCandidates: parsed.memoryCandidates ?? [],
  };
}

export async function generateMarketBriefWithGrounding(params: {
  watchlist: WatchlistItem[];
  bossName: string;
  timeZone: string;
}): Promise<{
  summary: string;
  highlights: string[];
  watchlistUpdates: string[];
  sources: { title: string; uri: string }[];
  unavailableNotice?: string;
}> {
  const ai = getGeminiClient();
  const tickers =
    params.watchlist.map((w) => `${w.symbol} (${w.name})`).join(", ") ||
    "NIFTY 50, S&P 500, NASDAQ";

  const todayStr = new Date().toLocaleDateString("en-IN", {
    timeZone: params.timeZone || "Asia/Kolkata",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const prompt = `Today is ${todayStr} (${params.timeZone}).
Prepare a concise pre-market / morning financial and stock market briefing for ${params.bossName}.

Watchlist to check specifically: ${tickers}

STRICT ACCURACY RULES:
1. Use Google Search grounding to fetch real, current market developments, major index moves, key macro/economic news, and updates on the watchlist tickers above.
2. NEVER fabricate live prices, percentages, or breaking events. If real-time data for a specific symbol or market session is unavailable or closed/outdated, explicitly state that it is unavailable or show the last verified close with date.
3. Keep it crisp, scannable, and easy to digest.

Format your response EXACTLY with these markdown headings:
### Market Summary
(2-3 concise sentences)

### Key Developments
- bullet 1
- bullet 2
- bullet 3

### Watchlist Radar
- SYMBOL: concise verified update or clear note if live data unavailable`;

  const response = await ai.models.generateContent({
    model: MODEL_NAME,
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      temperature: 0.2,
    },
  });

  const text = response.text?.trim() || "";
  const groundingChunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: { title: string; uri: string }[] = [];
  const seenUris = new Set<string>();

  for (const chunk of groundingChunks) {
    const uri = chunk.web?.uri;
    const title = chunk.web?.title || uri;
    if (uri && title && !seenUris.has(uri)) {
      seenUris.add(uri);
      sources.push({ title, uri });
    }
  }

  // Parse markdown sections cleanly
  const summaryMatch = text.match(/### Market Summary\s*([\s\S]*?)(?=### Key Developments|$)/i);
  const devMatch = text.match(/### Key Developments\s*([\s\S]*?)(?=### Watchlist Radar|$)/i);
  const watchMatch = text.match(/### Watchlist Radar\s*([\s\S]*)$/i);

  const extractBullets = (block?: string): string[] =>
    (block || "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[-*•]\s+/.test(l))
      .map((l) => l.replace(/^[-*•]\s+/, "").trim());

  const summary = summaryMatch?.[1]?.trim() || text || "Market briefing currently unavailable.";
  const highlights = extractBullets(devMatch?.[1]);
  const watchlistUpdates = extractBullets(watchMatch?.[1]);

  return {
    summary,
    highlights,
    watchlistUpdates,
    sources: sources.slice(0, 6),
    unavailableNotice:
      sources.length === 0
        ? "Live Google Search grounding sources were unavailable for this request; verify current quotes before acting."
        : undefined,
  };
}

