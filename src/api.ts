import { Hono } from "hono";
import {
  authenticateRequest,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  checkLoginLockout,
  clearFailedLogins,
  createSessionToken,
  getSessionSecret,
  getTrustedClientIp,
  recordFailedLogin,
  timingSafeStringEqual,
  verifyCsrfForSession,
} from "./auth";
import {
  deleteAllowedAddress,
  deleteEmail,
  getEmailById,
  getLatestOtp,
  getSettings,
  listAllowedAddresses,
  listEmails,
  listRecipientStats,
  markAllRead,
  normalizeAddress,
  purgeExpiredEmails,
  purgeStaleLoginAttempts,
  setEmailRead,
  updateSettings,
  upsertAllowedAddress,
} from "./db";
import { sendOutboundEmail } from "./mail";
import { type AppEnv, type EmailDirection, type ReceiveMode, logEvent } from "./types";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function createApiRouter(): Hono<{ Bindings: AppEnv }> {
  const api = new Hono<{ Bindings: AppEnv }>();

  // Health endpoint (intentionally minimal, no sensitive config/path disclosure)
  api.get("/health", (c) => {
    return c.json({ ok: true, service: "domain-inbox" });
  });

  // Session check
  api.get("/auth/me", async (c) => {
    const authMethod = await authenticateRequest(c.req.raw, c.env);
    return c.json({
      authenticated: authMethod !== "none",
      method: authMethod,
    });
  });

  // Login with D1-backed 5-attempt lockout
  api.post("/auth/login", async (c) => {
    const configuredPassword = c.env.INBOX_PASSWORD?.trim();
    const sessionSecret = getSessionSecret(c.env);
    if (!configuredPassword || !sessionSecret) {
      logEvent("error", "auth_misconfigured", {
        hasPassword: Boolean(configuredPassword),
        hasSessionSecret: Boolean(sessionSecret),
      });
      return c.json(
        { error: "Server belum dikonfigurasi (INBOX_PASSWORD / SESSION_SECRET belum diset)." },
        503,
      );
    }

    const maxAttempts = Math.max(1, Number.parseInt(c.env.LOCKOUT_MAX_ATTEMPTS || "5", 10) || 5);
    const lockoutMinutes = Math.max(1, Number.parseInt(c.env.LOCKOUT_MINUTES || "15", 10) || 15);
    const ip = getTrustedClientIp(c.req.raw);

    const lockout = await checkLoginLockout(c.env.DB, ip, maxAttempts);
    if (lockout.locked) {
      return c.json(
        {
          error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${Math.ceil(lockout.retryAfterSeconds / 60)} menit.`,
          locked: true,
          retry_after_seconds: lockout.retryAfterSeconds,
        },
        429,
      );
    }

    let body: { password?: unknown };
    try {
      body = await c.req.json<{ password?: unknown }>();
    } catch {
      return c.json({ error: "Payload JSON tidak valid." }, 400);
    }

    const supplied = typeof body.password === "string" ? body.password : "";
    const valid = supplied.length > 0 && (await timingSafeStringEqual(supplied, configuredPassword));

    if (!valid) {
      const next = await recordFailedLogin(c.env.DB, ip, maxAttempts, lockoutMinutes);
      logEvent("warn", "auth_login_failed", {
        ip,
        failedCount: next.failedCount,
        locked: next.locked,
      });
      if (next.locked) {
        return c.json(
          {
            error: `Akun terkunci otomatis selama ${lockoutMinutes} menit setelah ${maxAttempts} kali salah password.`,
            locked: true,
            retry_after_seconds: next.retryAfterSeconds,
          },
          429,
        );
      }
      return c.json(
        {
          error: `Password salah. Sisa percobaan: ${next.remainingAttempts}.`,
          remaining_attempts: next.remainingAttempts,
        },
        401,
      );
    }

    await clearFailedLogins(c.env.DB, ip);
    const token = await createSessionToken(sessionSecret);
    const isHttps = new URL(c.req.url).protocol === "https:";
    logEvent("info", "auth_login_success", { ip });

    c.header("Set-Cookie", buildSessionCookieHeader(token, isHttps));
    return c.json({ ok: true });
  });

  api.post("/auth/logout", (c) => {
    const isHttps = new URL(c.req.url).protocol === "https:";
    c.header("Set-Cookie", buildClearSessionCookieHeader(isHttps));
    return c.json({ ok: true });
  });

  // Auth + CSRF guard for all remaining /api/* endpoints
  api.use("*", async (c, next) => {
    const authMethod = await authenticateRequest(c.req.raw, c.env);
    if (authMethod === "none") {
      return c.json({ error: "Unauthorized" }, 401);
    }
    if (authMethod === "session" && MUTATING_METHODS.has(c.req.method.toUpperCase())) {
      if (!verifyCsrfForSession(c.req.raw)) {
        return c.json({ error: "Forbidden: invalid CSRF origin/header." }, 403);
      }
    }
    await next();
  });

  // List emails with search & filters
  api.get("/emails", async (c) => {
    const q = c.req.query("q") || undefined;
    const recipient = c.req.query("recipient") || undefined;
    const unreadOnly = c.req.query("unread") === "1" || c.req.query("unread") === "true";
    const otpOnly = c.req.query("otp") === "1" || c.req.query("otp") === "true";
    const rawDir = c.req.query("direction");
    const direction: EmailDirection | "all" =
      rawDir === "outbound" || rawDir === "all" || rawDir === "inbound" ? rawDir : "inbound";
    const limit = Number.parseInt(c.req.query("limit") || "30", 10) || 30;
    const offset = Number.parseInt(c.req.query("offset") || "0", 10) || 0;

    const result = await listEmails(c.env.DB, {
      q,
      recipient,
      unreadOnly,
      otpOnly,
      direction,
      limit,
      offset,
    });
    return c.json(result);
  });

  // Latest OTP convenience endpoint for automation
  api.get("/otp/latest", async (c) => {
    const recipient = c.req.query("recipient") || undefined;
    const latest = await getLatestOtp(c.env.DB, recipient);
    if (!latest) {
      return c.json({ otp_code: null, email: null }, 404);
    }
    return c.json({
      otp_code: latest.otp_code,
      recipient: latest.recipient,
      sender: latest.sender,
      subject: latest.subject,
      created_at: latest.created_at,
      email_id: latest.id,
    });
  });

  // Mark all read
  api.post("/emails/mark-all-read", async (c) => {
    let recipient: string | undefined;
    try {
      const body = await c.req.json<{ recipient?: string }>();
      recipient = body.recipient;
    } catch {
      recipient = undefined;
    }
    const updated = await markAllRead(c.env.DB, recipient);
    return c.json({ ok: true, updated });
  });

  // Send / reply email via Cloudflare Email Sending
  api.post("/emails/send", async (c) => {
    let body: {
      from?: string;
      to?: string;
      subject?: string;
      text?: string;
      html?: string;
      in_reply_to?: string;
    };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Payload JSON tidak valid." }, 400);
    }

    try {
      const result = await sendOutboundEmail(c.env, {
        from: String(body.from || ""),
        to: String(body.to || ""),
        subject: String(body.subject || ""),
        text: String(body.text || ""),
        html: body.html ? String(body.html) : undefined,
        inReplyTo: body.in_reply_to ? String(body.in_reply_to) : undefined,
      });
      return c.json({ ok: true, id: result.id }, 201);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengirim email.";
      logEvent("warn", "email_send_failed", { error: msg });
      return c.json({ error: msg }, 400);
    }
  });

  // Single email detail
  api.get("/emails/:id", async (c) => {
    const id = c.req.param("id");
    const row = await getEmailById(c.env.DB, id);
    if (!row) {
      return c.json({ error: "Email tidak ditemukan." }, 404);
    }
    let attachments: unknown[] = [];
    try {
      const parsed: unknown = JSON.parse(row.attachments_json || "[]");
      if (Array.isArray(parsed)) attachments = parsed;
    } catch {
      attachments = [];
    }
    return c.json({
      email: {
        ...row,
        is_read: row.is_read === 1,
        attachments,
      },
    });
  });

  // Toggle read/unread
  api.patch("/emails/:id/read", async (c) => {
    const id = c.req.param("id");
    let body: { is_read?: unknown };
    try {
      body = await c.req.json<{ is_read?: unknown }>();
    } catch {
      return c.json({ error: "Payload JSON tidak valid." }, 400);
    }
    const ok = await setEmailRead(c.env.DB, id, Boolean(body.is_read));
    if (!ok) return c.json({ error: "Email tidak ditemukan." }, 404);
    return c.json({ ok: true });
  });

  // Delete email
  api.delete("/emails/:id", async (c) => {
    const id = c.req.param("id");
    const ok = await deleteEmail(c.env.DB, id);
    if (!ok) return c.json({ error: "Email tidak ditemukan." }, 404);
    return c.json({ ok: true });
  });

  // Distinct recipient addresses with counts
  api.get("/addresses", async (c) => {
    const addresses = await listRecipientStats(c.env.DB);
    return c.json({ addresses });
  });

  // Allowlist CRUD
  api.get("/allowlist", async (c) => {
    const items = await listAllowedAddresses(c.env.DB);
    return c.json({ items });
  });

  api.post("/allowlist", async (c) => {
    let body: { address?: string; label?: string; enabled?: boolean };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Payload JSON tidak valid." }, 400);
    }
    const raw = normalizeAddress(String(body.address || ""));
    if (!raw || raw.length > 254 || /\s/.test(raw)) {
      return c.json({ error: "Alamat tidak valid." }, 400);
    }
    const domain = normalizeAddress(c.env.MAIL_DOMAIN || "");
    const normalized = raw.includes("@") ? raw : domain ? `${raw}@${domain}` : raw;
    const item = await upsertAllowedAddress(
      c.env.DB,
      normalized,
      String(body.label || ""),
      body.enabled !== false,
    );
    return c.json({ ok: true, item }, 201);
  });

  api.delete("/allowlist/:address", async (c) => {
    const address = decodeURIComponent(c.req.param("address"));
    const deleted = await deleteAllowedAddress(c.env.DB, address);
    if (!deleted) return c.json({ error: "Alamat tidak ditemukan." }, 404);
    return c.json({ ok: true });
  });

  // Settings & channel readiness (never exposes secrets)
  api.get("/settings", async (c) => {
    const [settings, allowlist] = await Promise.all([
      getSettings(c.env.DB, c.env),
      listAllowedAddresses(c.env.DB),
    ]);
    return c.json({
      settings,
      allowlist,
      domain: c.env.MAIL_DOMAIN || "example.com",
      channels: {
        telegram: Boolean(c.env.TELEGRAM_BOT_TOKEN?.trim() && c.env.TELEGRAM_CHAT_ID?.trim()),
        discord: Boolean(c.env.DISCORD_WEBHOOK_URL?.trim()),
        webhook: Boolean(c.env.WEBHOOK_URL?.trim()),
        email_sending: Boolean(c.env.EMAIL && typeof c.env.EMAIL.send === "function"),
      },
    });
  });

  api.put("/settings", async (c) => {
    let body: {
      receive_mode?: unknown;
      retention_days?: unknown;
      notify_enabled?: unknown;
      notify_otp_only?: unknown;
    };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Payload JSON tidak valid." }, 400);
    }

    const patch: {
      receive_mode?: ReceiveMode;
      retention_days?: number;
      notify_enabled?: boolean;
      notify_otp_only?: boolean;
    } = {};

    if (body.receive_mode === "catch_all" || body.receive_mode === "allowlist") {
      patch.receive_mode = body.receive_mode;
    }
    if (typeof body.retention_days === "number" && Number.isFinite(body.retention_days)) {
      patch.retention_days = body.retention_days;
    }
    if (typeof body.notify_enabled === "boolean") {
      patch.notify_enabled = body.notify_enabled;
    }
    if (typeof body.notify_otp_only === "boolean") {
      patch.notify_otp_only = body.notify_otp_only;
    }

    await updateSettings(c.env.DB, patch);
    const updated = await getSettings(c.env.DB, c.env);
    return c.json({ ok: true, settings: updated });
  });

  // Manual trigger for retention cleanup
  api.post("/maintenance/purge", async (c) => {
    const settings = await getSettings(c.env.DB, c.env);
    const [deletedEmails, deletedLockouts] = await Promise.all([
      purgeExpiredEmails(c.env.DB, settings.retention_days),
      purgeStaleLoginAttempts(c.env.DB),
    ]);
    logEvent("info", "manual_purge", {
      retentionDays: settings.retention_days,
      deletedEmails,
      deletedLockouts,
    });
    return c.json({
      ok: true,
      retention_days: settings.retention_days,
      deleted_emails: deletedEmails,
      deleted_lockouts: deletedLockouts,
    });
  });

  return api;
}
