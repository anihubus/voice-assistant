import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { Pool } from "pg";
import { getEnvConfig } from "./env";
import { decryptSensitiveText, encryptSensitiveText } from "./crypto";
import type {
  ChatMessage,
  MeetingSummaryData,
  MemoryCategory,
  MemoryItem,
  UserSettings,
  WatchlistItem,
} from "@/types/sally";

export interface StoredUser {
  id: string;
  email: string | null;
  name: string;
  picture: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredOAuthToken {
  userId: string;
  provider: "google";
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scope: string;
  updatedAt: string;
}

interface LocalDbShape {
  users: StoredUser[];
  oauthTokens: Array<{
    userId: string;
    provider: "google";
    encryptedAccessToken: string;
    encryptedRefreshToken: string | null;
    expiresAt: number;
    scope: string;
    updatedAt: string;
  }>;
  memories: MemoryItem[];
  watchlist: Array<WatchlistItem & { userId: string }>;
  meetings: Array<MeetingSummaryData & { id: string; userId: string }>;
  settings: Array<UserSettings & { userId: string }>;
  chatMessages: Array<ChatMessage & { userId: string }>;
}

const DEFAULT_SETTINGS: UserSettings = {
  wakePhraseEnabled: true,
  autoSpeak: true,
  voiceLanguage: "en-IN",
  bossName: "Boss",
  timeZone: "Asia/Kolkata",
};

const DEFAULT_WATCHLIST: Array<{ symbol: string; name: string }> = [
  { symbol: "NIFTY 50", name: "Nifty 50 Index" },
  { symbol: "NVDA", name: "NVIDIA Corp." },
  { symbol: "GOOGL", name: "Alphabet Inc." },
  { symbol: "RELIANCE.NS", name: "Reliance Industries" },
];

let pgPool: Pool | null = null;
let pgSchemaInitialized = false;
let localWriteLock: Promise<void> = Promise.resolve();

function isPostgresEnabled(): boolean {
  const { databaseUrl } = getEnvConfig();
  return databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://");
}

function getPool(): Pool {
  if (!pgPool) {
    const { databaseUrl } = getEnvConfig();
    pgPool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      ssl: databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1")
        ? undefined
        : { rejectUnauthorized: false },
    });
  }
  return pgPool;
}

async function ensurePgSchema(): Promise<Pool> {
  const pool = getPool();
  if (pgSchemaInitialized) {
    return pool;
  }
  const statements = `
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT,
      name TEXT NOT NULL,
      picture TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      encrypted_access_token TEXT NOT NULL,
      encrypted_refresh_token TEXT,
      expires_at BIGINT NOT NULL,
      scope TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (user_id, provider)
    );
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      importance INTEGER NOT NULL DEFAULT 3,
      source TEXT NOT NULL DEFAULT 'auto',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_memories_user_id ON memories(user_id);
    CREATE TABLE IF NOT EXISTS watchlist (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_watchlist_user_id ON watchlist(user_id);
    CREATE TABLE IF NOT EXISTS meetings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      transcript TEXT NOT NULL,
      key_points JSONB NOT NULL DEFAULT '[]'::jsonb,
      summary TEXT NOT NULL,
      decisions JSONB NOT NULL DEFAULT '[]'::jsonb,
      action_items JSONB NOT NULL DEFAULT '[]'::jsonb,
      memory_candidates JSONB NOT NULL DEFAULT '[]'::jsonb,
      saved_to_memory BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_meetings_user_id ON meetings(user_id);
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      wake_phrase_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      auto_speak BOOLEAN NOT NULL DEFAULT TRUE,
      voice_language TEXT NOT NULL DEFAULT 'en-IN',
      boss_name TEXT NOT NULL DEFAULT 'Boss',
      time_zone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      meta JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_chat_messages_user_id ON chat_messages(user_id);
  `;
  await pool.query(statements);
  pgSchemaInitialized = true;
  return pool;
}

function getLocalDbPath(): string {
  return path.join(process.cwd(), ".data", "sally-db.json");
}

async function readLocalDb(): Promise<LocalDbShape> {
  const filePath = getLocalDbPath();
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalDbShape>;
    return {
      users: parsed.users ?? [],
      oauthTokens: parsed.oauthTokens ?? [],
      memories: parsed.memories ?? [],
      watchlist: parsed.watchlist ?? [],
      meetings: parsed.meetings ?? [],
      settings: parsed.settings ?? [],
      chatMessages: parsed.chatMessages ?? [],
    };
  } catch {
    return {
      users: [],
      oauthTokens: [],
      memories: [],
      watchlist: [],
      meetings: [],
      settings: [],
      chatMessages: [],
    };
  }
}

async function withLocalDb<T>(
  mutator: (db: LocalDbShape) => Promise<T> | T,
  persist = true
): Promise<T> {
  let result!: T;
  localWriteLock = localWriteLock.then(async () => {
    const db = await readLocalDb();
    result = await mutator(db);
    if (persist) {
      const filePath = getLocalDbPath();
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, JSON.stringify(db, null, 2), "utf8");
    }
  });
  await localWriteLock;
  return result;
}

export async function upsertUser(input: {
  id: string;
  email?: string | null;
  name: string;
  picture?: string | null;
}): Promise<StoredUser> {
  const now = new Date().toISOString();
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `INSERT INTO users (id, email, name, picture, created_at, updated_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       ON CONFLICT (id) DO UPDATE SET
         email = COALESCE(EXCLUDED.email, users.email),
         name = EXCLUDED.name,
         picture = COALESCE(EXCLUDED.picture, users.picture),
         updated_at = NOW()
       RETURNING id, email, name, picture, created_at, updated_at`,
      [input.id, input.email ?? null, input.name, input.picture ?? null]
    );
    const row = res.rows[0];
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      picture: row.picture,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  return withLocalDb((db) => {
    const existing = db.users.find((u) => u.id === input.id);
    if (existing) {
      existing.email = input.email ?? existing.email;
      existing.name = input.name;
      existing.picture = input.picture ?? existing.picture;
      existing.updatedAt = now;
      return existing;
    }
    const created: StoredUser = {
      id: input.id,
      email: input.email ?? null,
      name: input.name,
      picture: input.picture ?? null,
      createdAt: now,
      updatedAt: now,
    };
    db.users.push(created);
    return created;
  });
}

export async function getUserById(userId: string): Promise<StoredUser | null> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT id, email, name, picture, created_at, updated_at FROM users WHERE id = $1`,
      [userId]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      picture: row.picture,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  return withLocalDb((db) => db.users.find((u) => u.id === userId) ?? null, false);
}

export async function saveGoogleTokens(input: {
  userId: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt: number;
  scope: string;
}): Promise<void> {
  const encAccess = encryptSensitiveText(input.accessToken);
  const encRefresh = input.refreshToken ? encryptSensitiveText(input.refreshToken) : null;
  const now = new Date().toISOString();

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO oauth_tokens (user_id, provider, encrypted_access_token, encrypted_refresh_token, expires_at, scope, updated_at)
       VALUES ($1, 'google', $2, $3, $4, $5, NOW())
       ON CONFLICT (user_id, provider) DO UPDATE SET
         encrypted_access_token = EXCLUDED.encrypted_access_token,
         encrypted_refresh_token = COALESCE(EXCLUDED.encrypted_refresh_token, oauth_tokens.encrypted_refresh_token),
         expires_at = EXCLUDED.expires_at,
         scope = CASE WHEN EXCLUDED.scope <> '' THEN EXCLUDED.scope ELSE oauth_tokens.scope END,
         updated_at = NOW()`,
      [input.userId, encAccess, encRefresh, input.expiresAt, input.scope]
    );
    return;
  }

  await withLocalDb((db) => {
    const existing = db.oauthTokens.find(
      (t) => t.userId === input.userId && t.provider === "google"
    );
    if (existing) {
      existing.encryptedAccessToken = encAccess;
      if (encRefresh) existing.encryptedRefreshToken = encRefresh;
      existing.expiresAt = input.expiresAt;
      if (input.scope) existing.scope = input.scope;
      existing.updatedAt = now;
    } else {
      db.oauthTokens.push({
        userId: input.userId,
        provider: "google",
        encryptedAccessToken: encAccess,
        encryptedRefreshToken: encRefresh,
        expiresAt: input.expiresAt,
        scope: input.scope,
        updatedAt: now,
      });
    }
  });
}

export async function getGoogleTokens(userId: string): Promise<StoredOAuthToken | null> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT user_id, provider, encrypted_access_token, encrypted_refresh_token, expires_at, scope, updated_at
       FROM oauth_tokens WHERE user_id = $1 AND provider = 'google'`,
      [userId]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    try {
      return {
        userId: row.user_id,
        provider: "google",
        accessToken: decryptSensitiveText(row.encrypted_access_token),
        refreshToken: row.encrypted_refresh_token
          ? decryptSensitiveText(row.encrypted_refresh_token)
          : null,
        expiresAt: Number(row.expires_at),
        scope: row.scope,
        updatedAt: new Date(row.updated_at).toISOString(),
      };
    } catch {
      return null;
    }
  }

  return withLocalDb((db) => {
    const row = db.oauthTokens.find(
      (t) => t.userId === userId && t.provider === "google"
    );
    if (!row) return null;
    try {
      return {
        userId: row.userId,
        provider: "google",
        accessToken: decryptSensitiveText(row.encryptedAccessToken),
        refreshToken: row.encryptedRefreshToken
          ? decryptSensitiveText(row.encryptedRefreshToken)
          : null,
        expiresAt: row.expiresAt,
        scope: row.scope,
        updatedAt: row.updatedAt,
      };
    } catch {
      return null;
    }
  }, false);
}

export async function deleteGoogleTokens(userId: string): Promise<void> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    await pool.query(
      `DELETE FROM oauth_tokens WHERE user_id = $1 AND provider = 'google'`,
      [userId]
    );
    return;
  }
  await withLocalDb((db) => {
    db.oauthTokens = db.oauthTokens.filter(
      (t) => !(t.userId === userId && t.provider === "google")
    );
  });
}

/**
 * Migrates data created under a pre-login local owner ID to a newly authenticated Google user ID.
 */
export async function migrateLocalUserData(
  fromUserId: string,
  toUserId: string
): Promise<void> {
  if (!fromUserId || fromUserId === toUserId) return;

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    await pool.query(`UPDATE memories SET user_id = $1 WHERE user_id = $2`, [toUserId, fromUserId]);
    await pool.query(`UPDATE meetings SET user_id = $1 WHERE user_id = $2`, [toUserId, fromUserId]);
    await pool.query(`UPDATE chat_messages SET user_id = $1 WHERE user_id = $2`, [toUserId, fromUserId]);
    const existingWatchlist = await pool.query(
      `SELECT count(*)::int AS cnt FROM watchlist WHERE user_id = $1`,
      [toUserId]
    );
    if (existingWatchlist.rows[0].cnt === 0) {
      await pool.query(`UPDATE watchlist SET user_id = $1 WHERE user_id = $2`, [toUserId, fromUserId]);
    }
    const existingSettings = await pool.query(
      `SELECT user_id FROM user_settings WHERE user_id = $1`,
      [toUserId]
    );
    if (existingSettings.rows.length === 0) {
      await pool.query(`UPDATE user_settings SET user_id = $1 WHERE user_id = $2`, [toUserId, fromUserId]);
    }
    return;
  }

  await withLocalDb((db) => {
    for (const m of db.memories) {
      if (m.userId === fromUserId) m.userId = toUserId;
    }
    for (const mt of db.meetings) {
      if (mt.userId === fromUserId) mt.userId = toUserId;
    }
    for (const msg of db.chatMessages) {
      if (msg.userId === fromUserId) msg.userId = toUserId;
    }
    if (!db.watchlist.some((w) => w.userId === toUserId)) {
      for (const w of db.watchlist) {
        if (w.userId === fromUserId) w.userId = toUserId;
      }
    }
    if (!db.settings.some((s) => s.userId === toUserId)) {
      for (const s of db.settings) {
        if (s.userId === fromUserId) s.userId = toUserId;
      }
    }
  });
}

// ---------------- MEMORIES ----------------

export async function listMemories(userId: string): Promise<MemoryItem[]> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT id, user_id, content, category, importance, source, created_at, updated_at
       FROM memories WHERE user_id = $1 ORDER BY importance DESC, updated_at DESC`,
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      content: r.content,
      category: r.category as MemoryCategory,
      importance: Number(r.importance),
      source: r.source as MemoryItem["source"],
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  return withLocalDb(
    (db) =>
      db.memories
        .filter((m) => m.userId === userId)
        .sort((a, b) => b.importance - a.importance || b.updatedAt.localeCompare(a.updatedAt)),
    false
  );
}

export async function createMemory(input: {
  userId: string;
  content: string;
  category: MemoryCategory;
  importance?: number;
  source?: MemoryItem["source"];
}): Promise<MemoryItem> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const importance = Math.min(5, Math.max(1, input.importance ?? 3));
  const source = input.source ?? "manual";

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `INSERT INTO memories (id, user_id, content, category, importance, source, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
       RETURNING id, user_id, content, category, importance, source, created_at, updated_at`,
      [id, input.userId, input.content.trim(), input.category, importance, source]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      content: r.content,
      category: r.category as MemoryCategory,
      importance: Number(r.importance),
      source: r.source,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  return withLocalDb((db) => {
    const item: MemoryItem = {
      id,
      userId: input.userId,
      content: input.content.trim(),
      category: input.category,
      importance,
      source,
      createdAt: now,
      updatedAt: now,
    };
    db.memories.push(item);
    return item;
  });
}

export async function updateMemory(input: {
  id: string;
  userId: string;
  content?: string;
  category?: MemoryCategory;
  importance?: number;
}): Promise<MemoryItem | null> {
  const now = new Date().toISOString();

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const existingRes = await pool.query(
      `SELECT id, user_id, content, category, importance, source, created_at, updated_at
       FROM memories WHERE id = $1 AND user_id = $2`,
      [input.id, input.userId]
    );
    if (existingRes.rows.length === 0) return null;
    const prev = existingRes.rows[0];
    const nextContent = input.content !== undefined ? input.content.trim() : prev.content;
    const nextCategory = input.category ?? prev.category;
    const nextImportance =
      input.importance !== undefined
        ? Math.min(5, Math.max(1, input.importance))
        : prev.importance;

    const res = await pool.query(
      `UPDATE memories SET content = $1, category = $2, importance = $3, updated_at = NOW()
       WHERE id = $4 AND user_id = $5
       RETURNING id, user_id, content, category, importance, source, created_at, updated_at`,
      [nextContent, nextCategory, nextImportance, input.id, input.userId]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      content: r.content,
      category: r.category as MemoryCategory,
      importance: Number(r.importance),
      source: r.source,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }

  return withLocalDb((db) => {
    const item = db.memories.find((m) => m.id === input.id && m.userId === input.userId);
    if (!item) return null;
    if (input.content !== undefined) item.content = input.content.trim();
    if (input.category !== undefined) item.category = input.category;
    if (input.importance !== undefined) {
      item.importance = Math.min(5, Math.max(1, input.importance));
    }
    item.updatedAt = now;
    return item;
  });
}

export async function deleteMemory(id: string, userId: string): Promise<boolean> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(`DELETE FROM memories WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  return withLocalDb((db) => {
    const before = db.memories.length;
    db.memories = db.memories.filter((m) => !(m.id === id && m.userId === userId));
    return db.memories.length < before;
  });
}

// ---------------- WATCHLIST ----------------

export async function listWatchlist(userId: string): Promise<WatchlistItem[]> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT id, symbol, name, created_at FROM watchlist WHERE user_id = $1 ORDER BY created_at ASC`,
      [userId]
    );
    if (res.rows.length === 0) {
      for (const def of DEFAULT_WATCHLIST) {
        await pool.query(
          `INSERT INTO watchlist (id, user_id, symbol, name, created_at) VALUES ($1, $2, $3, $4, NOW())`,
          [crypto.randomUUID(), userId, def.symbol, def.name]
        );
      }
      const seeded = await pool.query(
        `SELECT id, symbol, name, created_at FROM watchlist WHERE user_id = $1 ORDER BY created_at ASC`,
        [userId]
      );
      return seeded.rows.map((r) => ({
        id: r.id,
        symbol: r.symbol,
        name: r.name,
        createdAt: new Date(r.created_at).toISOString(),
      }));
    }
    return res.rows.map((r) => ({
      id: r.id,
      symbol: r.symbol,
      name: r.name,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  return withLocalDb((db) => {
    let items = db.watchlist.filter((w) => w.userId === userId);
    if (items.length === 0) {
      const now = new Date().toISOString();
      items = DEFAULT_WATCHLIST.map((def) => ({
        id: crypto.randomUUID(),
        userId,
        symbol: def.symbol,
        name: def.name,
        createdAt: now,
      }));
      db.watchlist.push(...items);
    }
    return items.map(({ id, symbol, name, createdAt }) => ({ id, symbol, name, createdAt }));
  });
}

export async function addWatchlistItem(
  userId: string,
  symbol: string,
  name: string
): Promise<WatchlistItem> {
  const id = crypto.randomUUID();
  const cleanSymbol = symbol.trim().toUpperCase();
  const cleanName = name.trim() || cleanSymbol;
  const now = new Date().toISOString();

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const existing = await pool.query(
      `SELECT id, symbol, name, created_at FROM watchlist WHERE user_id = $1 AND UPPER(symbol) = $2`,
      [userId, cleanSymbol]
    );
    if (existing.rows.length > 0) {
      const r = existing.rows[0];
      return {
        id: r.id,
        symbol: r.symbol,
        name: r.name,
        createdAt: new Date(r.created_at).toISOString(),
      };
    }
    const res = await pool.query(
      `INSERT INTO watchlist (id, user_id, symbol, name, created_at) VALUES ($1, $2, $3, $4, NOW()) RETURNING id, symbol, name, created_at`,
      [id, userId, cleanSymbol, cleanName]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      symbol: r.symbol,
      name: r.name,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  return withLocalDb((db) => {
    const existing = db.watchlist.find(
      (w) => w.userId === userId && w.symbol.toUpperCase() === cleanSymbol
    );
    if (existing) {
      return {
        id: existing.id,
        symbol: existing.symbol,
        name: existing.name,
        createdAt: existing.createdAt,
      };
    }
    const created = { id, userId, symbol: cleanSymbol, name: cleanName, createdAt: now };
    db.watchlist.push(created);
    return { id, symbol: cleanSymbol, name: cleanName, createdAt: now };
  });
}

export async function removeWatchlistItem(id: string, userId: string): Promise<boolean> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(`DELETE FROM watchlist WHERE id = $1 AND user_id = $2`, [
      id,
      userId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }
  return withLocalDb((db) => {
    const before = db.watchlist.length;
    db.watchlist = db.watchlist.filter((w) => !(w.id === id && w.userId === userId));
    return db.watchlist.length < before;
  });
}

// ---------------- SETTINGS ----------------

export async function getUserSettings(userId: string): Promise<UserSettings> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT wake_phrase_enabled, auto_speak, voice_language, boss_name, time_zone FROM user_settings WHERE user_id = $1`,
      [userId]
    );
    if (res.rows.length === 0) return { ...DEFAULT_SETTINGS };
    const r = res.rows[0];
    return {
      wakePhraseEnabled: Boolean(r.wake_phrase_enabled),
      autoSpeak: Boolean(r.auto_speak),
      voiceLanguage: r.voice_language === "en-US" ? "en-US" : "en-IN",
      bossName: r.boss_name || "Boss",
      timeZone: r.time_zone || "Asia/Kolkata",
    };
  }

  return withLocalDb((db) => {
    const found = db.settings.find((s) => s.userId === userId);
    if (!found) return { ...DEFAULT_SETTINGS };
    return {
      wakePhraseEnabled: found.wakePhraseEnabled,
      autoSpeak: found.autoSpeak,
      voiceLanguage: found.voiceLanguage,
      bossName: found.bossName,
      timeZone: found.timeZone,
    };
  }, false);
}

export async function updateUserSettings(
  userId: string,
  patch: Partial<UserSettings>
): Promise<UserSettings> {
  const current = await getUserSettings(userId);
  const next: UserSettings = {
    wakePhraseEnabled: patch.wakePhraseEnabled ?? current.wakePhraseEnabled,
    autoSpeak: patch.autoSpeak ?? current.autoSpeak,
    voiceLanguage: patch.voiceLanguage ?? current.voiceLanguage,
    bossName: patch.bossName?.trim() || current.bossName,
    timeZone: patch.timeZone?.trim() || current.timeZone,
  };

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO user_settings (user_id, wake_phrase_enabled, auto_speak, voice_language, boss_name, time_zone, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         wake_phrase_enabled = EXCLUDED.wake_phrase_enabled,
         auto_speak = EXCLUDED.auto_speak,
         voice_language = EXCLUDED.voice_language,
         boss_name = EXCLUDED.boss_name,
         time_zone = EXCLUDED.time_zone,
         updated_at = NOW()`,
      [
        userId,
        next.wakePhraseEnabled,
        next.autoSpeak,
        next.voiceLanguage,
        next.bossName,
        next.timeZone,
      ]
    );
    return next;
  }

  await withLocalDb((db) => {
    const idx = db.settings.findIndex((s) => s.userId === userId);
    if (idx >= 0) {
      db.settings[idx] = { userId, ...next };
    } else {
      db.settings.push({ userId, ...next });
    }
  });
  return next;
}

// ---------------- MEETINGS ----------------

export async function saveMeetingRecord(
  userId: string,
  data: Omit<MeetingSummaryData, "id" | "createdAt">
): Promise<MeetingSummaryData> {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO meetings (id, user_id, title, transcript, key_points, summary, decisions, action_items, memory_candidates, saved_to_memory, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, NOW())`,
      [
        id,
        userId,
        data.title,
        data.transcript,
        JSON.stringify(data.keyPoints),
        data.summary,
        JSON.stringify(data.decisions),
        JSON.stringify(data.actionItems),
        JSON.stringify(data.memoryCandidates),
        Boolean(data.savedToMemory),
      ]
    );
    return { id, ...data, createdAt };
  }

  return withLocalDb((db) => {
    const record = { id, userId, ...data, createdAt };
    db.meetings.unshift(record);
    return { id, ...data, createdAt };
  });
}

export async function listMeetings(userId: string): Promise<MeetingSummaryData[]> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT id, title, transcript, key_points, summary, decisions, action_items, memory_candidates, saved_to_memory, created_at
       FROM meetings WHERE user_id = $1 ORDER BY created_at DESC LIMIT 25`,
      [userId]
    );
    return res.rows.map((r) => ({
      id: r.id,
      title: r.title,
      transcript: r.transcript,
      keyPoints: r.key_points ?? [],
      summary: r.summary,
      decisions: r.decisions ?? [],
      actionItems: r.action_items ?? [],
      memoryCandidates: r.memory_candidates ?? [],
      savedToMemory: Boolean(r.saved_to_memory),
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  return withLocalDb(
    (db) =>
      db.meetings
        .filter((m) => m.userId === userId)
        .slice(0, 25)
        .map((m) => ({
          id: m.id,
          title: m.title,
          transcript: m.transcript,
          keyPoints: m.keyPoints,
          summary: m.summary,
          decisions: m.decisions,
          actionItems: m.actionItems,
          memoryCandidates: m.memoryCandidates,
          savedToMemory: m.savedToMemory,
          createdAt: m.createdAt,
        })),
    false
  );
}

// ---------------- CHAT HISTORY ----------------

export async function listChatMessages(userId: string, limit = 50): Promise<ChatMessage[]> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(
      `SELECT id, role, content, meta, created_at FROM chat_messages
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, limit]
    );
    return res.rows
      .reverse()
      .map((r) => ({
        id: r.id,
        role: r.role as ChatMessage["role"],
        content: r.content,
        meta: r.meta ?? undefined,
        createdAt: new Date(r.created_at).toISOString(),
      }));
  }

  return withLocalDb(
    (db) =>
      db.chatMessages
        .filter((m) => m.userId === userId)
        .slice(-limit)
        .map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          meta: m.meta,
          createdAt: m.createdAt,
        })),
    false
  );
}

export async function appendChatMessage(
  userId: string,
  message: Omit<ChatMessage, "id" | "createdAt">
): Promise<ChatMessage> {
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    await pool.query(
      `INSERT INTO chat_messages (id, user_id, role, content, meta, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, NOW())`,
      [id, userId, message.role, message.content, message.meta ? JSON.stringify(message.meta) : null]
    );
    return { id, ...message, createdAt };
  }

  return withLocalDb((db) => {
    const rec = { id, userId, ...message, createdAt };
    db.chatMessages.push(rec);
    if (db.chatMessages.length > 500) {
      db.chatMessages = db.chatMessages.slice(-400);
    }
    return { id, ...message, createdAt };
  });
}

export async function clearChatMessages(userId: string): Promise<void> {
  if (isPostgresEnabled()) {
    const pool = await ensurePgSchema();
    await pool.query(`DELETE FROM chat_messages WHERE user_id = $1`, [userId]);
    return;
  }
  await withLocalDb((db) => {
    db.chatMessages = db.chatMessages.filter((m) => m.userId !== userId);
  });
}
