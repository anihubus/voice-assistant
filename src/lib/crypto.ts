import crypto from "crypto";
import { getEnvConfig } from "./env";

let cachedEphemeralSecret: string | null = null;

/**
 * Returns the server signing/encryption secret.
 * Uses NEXTAUTH_SECRET when set; in local dev without NEXTAUTH_SECRET,
 * generates a per-process ephemeral secret (never hardcoded).
 */
export function getServerSecret(): string {
  const { nextAuthSecret } = getEnvConfig();
  if (nextAuthSecret && nextAuthSecret.length >= 16) {
    return nextAuthSecret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("NEXTAUTH_SECRET must be configured with at least 16 characters in production.");
  }
  if (!cachedEphemeralSecret) {
    cachedEphemeralSecret = crypto.randomBytes(32).toString("hex");
  }
  return cachedEphemeralSecret;
}

function deriveAesKey(secret: string): Buffer {
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptSensitiveText(plainText: string): string {
  const key = deriveAesKey(getServerSecret());
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${authTag.toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptSensitiveText(cipherPayload: string): string {
  const parts = cipherPayload.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted payload format");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveAesKey(getServerSecret());
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

