import type { AppEnv } from "./types";

export const SESSION_COOKIE_NAME = "domain_inbox_session";
const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Constant-time equality over SHA-256 digests so secret length is never leaked.
 * Uses Cloudflare Workers' `crypto.subtle.timingSafeEqual` when available and
 * falls back to constant-time XOR reduction on fixed 32-byte digests in Node tests.
 */
export async function timingSafeStringEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);

  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);

  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (x: ArrayBufferView, y: ArrayBufferView) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(bytesA, bytesB);
  }

  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i]! ^ bytesB[i]!;
  }
  return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export function getSessionSecret(env: AppEnv): string | null {
  const explicit = env.SESSION_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  return null;
}

export async function createSessionToken(secret: string, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const enc = new TextEncoder();
  const payloadBytes = enc.encode(
    JSON.stringify({
      sub: "inbox_admin",
      jti: crypto.randomUUID(),
      iat: nowSec,
      exp: nowSec + SESSION_TTL_SEC,
    }),
  );
  const payloadB64 = base64UrlEncode(payloadBytes);
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(payloadB64));
  const sigB64 = base64UrlEncode(new Uint8Array(sigBuf));
  return `${payloadB64}.${sigB64}`;
}

export async function verifySessionToken(
  token: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return false;

  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  const sigBytes = base64UrlDecode(sigB64);
  if (!sigBytes || sigBytes.length !== 32) return false;

  const key = await importHmacKey(secret);
  const enc = new TextEncoder();
  const validSig = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(payloadB64));
  if (!validSig) return false;

  const payloadBytes = base64UrlDecode(payloadB64);
  if (!payloadBytes) return false;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (parsed.sub !== "inbox_admin") return false;
    if (typeof parsed.exp !== "number" || parsed.exp <= nowSec) return false;
    return true;
  } catch {
    return false;
  }
}

export function extractCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return null;
}

export function buildSessionCookieHeader(token: string, isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

/**
 * Trust Cloudflare's edge-populated `CF-Connecting-IP` header, never client-spoofable
 * leftmost `X-Forwarded-For`. Falls back to `X-Real-IP` or `"local"` in dev.
 */
export function getTrustedClientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "local"
  );
}

export interface LockoutStatus {
  locked: boolean;
  failedCount: number;
  remainingAttempts: number;
  retryAfterSeconds: number;
}

export async function checkLoginLockout(
  db: D1Database,
  ip: string,
  maxAttempts: number,
  nowMs = Date.now(),
): Promise<LockoutStatus> {
  const row = await db
    .prepare("SELECT failed_count, locked_until FROM login_attempts WHERE ip = ?")
    .bind(ip)
    .first<{ failed_count: number; locked_until: number }>();

  if (!row) {
    return { locked: false, failedCount: 0, remainingAttempts: maxAttempts, retryAfterSeconds: 0 };
  }

  if (row.locked_until > nowMs) {
    return {
      locked: true,
      failedCount: row.failed_count,
      remainingAttempts: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((row.locked_until - nowMs) / 1000)),
    };
  }

  // Lockout expired previously — reset counter cleanly
  if (row.locked_until > 0 && row.locked_until <= nowMs) {
    await db.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
    return { locked: false, failedCount: 0, remainingAttempts: maxAttempts, retryAfterSeconds: 0 };
  }

  return {
    locked: false,
    failedCount: row.failed_count,
    remainingAttempts: Math.max(0, maxAttempts - row.failed_count),
    retryAfterSeconds: 0,
  };
}

export async function recordFailedLogin(
  db: D1Database,
  ip: string,
  maxAttempts: number,
  lockoutMinutes: number,
  nowMs = Date.now(),
): Promise<LockoutStatus> {
  const current = await checkLoginLockout(db, ip, maxAttempts, nowMs);
  if (current.locked) return current;

  const nextCount = current.failedCount + 1;
  const shouldLock = nextCount >= maxAttempts;
  const lockedUntil = shouldLock ? nowMs + lockoutMinutes * 60 * 1000 : 0;

  await db
    .prepare(
      `INSERT INTO login_attempts (ip, failed_count, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(ip) DO UPDATE SET
         failed_count = excluded.failed_count,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`,
    )
    .bind(ip, nextCount, lockedUntil, nowMs)
    .run();

  return {
    locked: shouldLock,
    failedCount: nextCount,
    remainingAttempts: Math.max(0, maxAttempts - nextCount),
    retryAfterSeconds: shouldLock ? lockoutMinutes * 60 : 0,
  };
}

export async function clearFailedLogins(db: D1Database, ip: string): Promise<void> {
  await db.prepare("DELETE FROM login_attempts WHERE ip = ?").bind(ip).run();
}

export type AuthMethod = "session" | "api_key" | "none";

export async function authenticateRequest(request: Request, env: AppEnv): Promise<AuthMethod> {
  // 1. Check Bearer API Key for automation
  const apiKey = env.API_KEY?.trim();
  const authHeader = request.headers.get("authorization")?.trim() ?? "";
  if (apiKey && authHeader.toLowerCase().startsWith("bearer ")) {
    const supplied = authHeader.slice(7).trim();
    if (supplied && (await timingSafeStringEqual(supplied, apiKey))) {
      return "api_key";
    }
    return "none";
  }

  // 2. Check signed HttpOnly session cookie
  const secret = getSessionSecret(env);
  if (!secret) return "none";
  const cookieToken = extractCookie(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (!cookieToken) return "none";
  const valid = await verifySessionToken(cookieToken, secret);
  return valid ? "session" : "none";
}

/**
 * Defense-in-depth CSRF check for cookie-authenticated mutations.
 * Bearer API key callers are exempt.
 */
export function verifyCsrfForSession(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const reqOrigin = new URL(request.url).origin;
      if (origin !== reqOrigin) return false;
    } catch {
      return false;
    }
  }
  return request.headers.get("x-requested-with") === "DomainInbox";
}
