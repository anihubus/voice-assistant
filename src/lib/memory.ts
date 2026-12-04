import type { MemoryCategory, MemoryItem } from "@/types/sally";
import { createMemory, listMemories, updateMemory } from "./db";

const STOP_WORDS = new Set([
  "the",
  "is",
  "at",
  "which",
  "on",
  "a",
  "an",
  "and",
  "or",
  "in",
  "to",
  "of",
  "for",
  "with",
  "my",
  "me",
  "i",
  "am",
  "are",
  "was",
  "were",
  "user",
  "boss",
  "that",
  "this",
  "it",
  "has",
  "have",
  "had",
  "be",
  "as",
  "by",
]);

function tokenize(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Selects the most relevant memories for a query while preserving core high-importance identity memories.
 */
export function selectRelevantMemories(
  allMemories: MemoryItem[],
  query: string,
  limit = 18
): MemoryItem[] {
  if (allMemories.length <= limit) return allMemories;

  const queryTokens = tokenize(query);
  const scored = allMemories.map((mem) => {
    const memTokens = tokenize(mem.content);
    const overlap = jaccardSimilarity(queryTokens, memTokens);
    const coreBonus = mem.importance >= 4 || mem.category === "personal" ? 0.35 : 0;
    const importanceScore = mem.importance * 0.08;
    return {
      mem,
      score: overlap * 2 + coreBonus + importanceScore,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.mem);
}

export interface MemoryCandidateInput {
  content: string;
  category: MemoryCategory;
  importance?: number;
  replacesHint?: string;
}

const EPHEMERAL_PATTERNS = [
  /^(hi|hello|hey|ok|okay|thanks|thank you|bye|good morning|good night)/i,
  /\b(right now|at the moment|today's weather|what time is it)\b/i,
];

/**
 * Persists new memory candidates while preventing duplicates and resolving contradictions.
 */
export async function reconcileAndSaveMemories(
  userId: string,
  candidates: MemoryCandidateInput[],
  source: MemoryItem["source"] = "auto"
): Promise<MemoryItem[]> {
  if (!candidates || candidates.length === 0) return [];

  const existing = await listMemories(userId);
  const saved: MemoryItem[] = [];

  for (const cand of candidates) {
    const cleanContent = cand.content.trim();
    if (cleanContent.length < 8 || cleanContent.length > 350) continue;
    if (EPHEMERAL_PATTERNS.some((re) => re.test(cleanContent))) continue;

    const candTokens = tokenize(cleanContent);
    if (candTokens.size < 2) continue;

    // 1. Check explicit contradiction/replacement hint from Gemini
    if (cand.replacesHint) {
      const hintTokens = tokenize(cand.replacesHint);
      const target = existing.find(
        (m) =>
          m.category === cand.category &&
          jaccardSimilarity(tokenize(m.content), hintTokens) >= 0.45
      );
      if (target) {
        const updated = await updateMemory({
          id: target.id,
          userId,
          content: cleanContent,
          category: cand.category,
          importance: cand.importance ?? target.importance,
        });
        if (updated) {
          saved.push(updated);
          target.content = updated.content;
        }
        continue;
      }
    }

    // 2. Check near-duplicate in existing memories
    const duplicate = existing.find((m) => {
      const sim = jaccardSimilarity(tokenize(m.content), candTokens);
      return sim >= 0.72 || m.content.toLowerCase() === cleanContent.toLowerCase();
    });
    if (duplicate) {
      continue;
    }

    // 3. Check same-category strong key-prefix overlap (e.g. "User's favorite..." / "Lives in...")
    const prefix = cleanContent.split(":")[0]?.toLowerCase() ?? "";
    if (cleanContent.includes(":") && prefix.length >= 5) {
      const prefixConflict = existing.find(
        (m) =>
          m.category === cand.category &&
          m.content.toLowerCase().startsWith(`${prefix}:`)
      );
      if (prefixConflict) {
        const updated = await updateMemory({
          id: prefixConflict.id,
          userId,
          content: cleanContent,
          importance: cand.importance ?? prefixConflict.importance,
        });
        if (updated) {
          saved.push(updated);
          prefixConflict.content = updated.content;
        }
        continue;
      }
    }

    const created = await createMemory({
      userId,
      content: cleanContent,
      category: cand.category,
      importance: cand.importance ?? 3,
      source,
    });
    existing.unshift(created);
    saved.push(created);
  }

  return saved;
}

