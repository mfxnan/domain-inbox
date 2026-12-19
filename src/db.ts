import type {
  AllowedAddress,
  AppEnv,
  EmailDirection,
  EmailRecord,
  EmailSummary,
  InboxSettings,
  ReceiveMode,
} from "./types";

const MAX_BODY_CHARS = 500_000;

export function normalizeAddress(raw: string): string {
  return raw.trim().toLowerCase();
}

export function buildSnippet(textBody: string, htmlBody: string, maxLen = 160): string {
  const source =
    textBody && textBody.trim().length > 0
      ? textBody
      : htmlBody
          .replace(/<style[\s\S]*?<\/style>/gi, " ")
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<[^>]+>/g, " ");
  const clean = source.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

export function toSummary(row: EmailRecord): EmailSummary {
  let attachmentCount = 0;
  try {
    const parsed: unknown = JSON.parse(row.attachments_json || "[]");
    if (Array.isArray(parsed)) attachmentCount = parsed.length;
  } catch {
    attachmentCount = 0;
  }
  return {
    id: row.id,
    recipient: row.recipient,
    sender: row.sender,
    sender_name: row.sender_name,
    subject: row.subject,
    snippet: buildSnippet(row.text_body, row.html_body),
    otp_code: row.otp_code,
    direction: row.direction,
    is_read: row.is_read === 1,
    raw_size: row.raw_size,
    attachment_count: attachmentCount,
    created_at: row.created_at,
  };
}

export async function getSettings(db: D1Database, env: Pick<AppEnv, "RETENTION_DAYS">): Promise<InboxSettings> {
  const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const map = new Map<string, string>();
  for (const row of results ?? []) {
    map.set(row.key, row.value);
  }

  const rawMode = map.get("receive_mode");
  const receive_mode: ReceiveMode = rawMode === "allowlist" ? "allowlist" : "catch_all";
  const defaultRetention = Number.parseInt(env.RETENTION_DAYS || "30", 10) || 30;
  const parsedRetention = Number.parseInt(map.get("retention_days") || String(defaultRetention), 10);
  const retention_days = Number.isFinite(parsedRetention)
    ? Math.max(1, Math.min(365, parsedRetention))
    : defaultRetention;

  return {
    receive_mode,
    retention_days,
    notify_enabled: (map.get("notify_enabled") ?? "1") === "1",
    notify_otp_only: (map.get("notify_otp_only") ?? "0") === "1",
  };
}

export async function updateSettings(
  db: D1Database,
  patch: Partial<InboxSettings>,
): Promise<void> {
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];

  if (patch.receive_mode !== undefined) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind("receive_mode", patch.receive_mode === "allowlist" ? "allowlist" : "catch_all", now),
    );
  }
  if (patch.retention_days !== undefined) {
    const clamped = Math.max(1, Math.min(365, Math.floor(patch.retention_days)));
    stmts.push(
      db
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind("retention_days", String(clamped), now),
    );
  }
  if (patch.notify_enabled !== undefined) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind("notify_enabled", patch.notify_enabled ? "1" : "0", now),
    );
  }
  if (patch.notify_otp_only !== undefined) {
    stmts.push(
      db
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind("notify_otp_only", patch.notify_otp_only ? "1" : "0", now),
    );
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

export async function isRecipientAllowed(db: D1Database, recipient: string): Promise<boolean> {
  const norm = normalizeAddress(recipient);
  const localPart = norm.includes("@") ? norm.slice(0, norm.indexOf("@")) : norm;

  const row = await db
    .prepare(
      "SELECT address FROM allowed_addresses WHERE enabled = 1 AND (address = ? OR address = ?) LIMIT 1",
    )
    .bind(norm, localPart)
    .first<{ address: string }>();

  return row !== null;
}

export async function listAllowedAddresses(db: D1Database): Promise<AllowedAddress[]> {
  const { results } = await db
    .prepare("SELECT address, label, enabled, created_at FROM allowed_addresses ORDER BY created_at DESC")
    .all<AllowedAddress>();
  return results ?? [];
}

export async function upsertAllowedAddress(
  db: D1Database,
  address: string,
  label = "",
  enabled = true,
): Promise<AllowedAddress> {
  const norm = normalizeAddress(address);
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO allowed_addresses (address, label, enabled, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(address) DO UPDATE SET label = excluded.label, enabled = excluded.enabled`,
    )
    .bind(norm, label.trim().slice(0, 80), enabled ? 1 : 0, now)
    .run();

  return { address: norm, label: label.trim().slice(0, 80), enabled: enabled ? 1 : 0, created_at: now };
}

export async function deleteAllowedAddress(db: D1Database, address: string): Promise<boolean> {
  const norm = normalizeAddress(address);
  const res = await db.prepare("DELETE FROM allowed_addresses WHERE address = ?").bind(norm).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function insertEmail(db: D1Database, record: EmailRecord): Promise<void> {
  await db
    .prepare(
      `INSERT INTO emails (
        id, recipient, sender, sender_name, subject, text_body, html_body,
        otp_code, message_id, in_reply_to, direction, is_read, raw_size, attachments_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      record.id,
      normalizeAddress(record.recipient),
      normalizeAddress(record.sender),
      record.sender_name.slice(0, 200),
      record.subject.slice(0, 500),
      record.text_body.slice(0, MAX_BODY_CHARS),
      record.html_body.slice(0, MAX_BODY_CHARS),
      record.otp_code,
      record.message_id.slice(0, 300),
      record.in_reply_to.slice(0, 300),
      record.direction,
      record.is_read,
      record.raw_size,
      record.attachments_json,
      record.created_at,
    )
    .run();
}

export interface ListEmailsFilter {
  q?: string;
  recipient?: string;
  unreadOnly?: boolean;
  otpOnly?: boolean;
  direction?: EmailDirection | "all";
  limit?: number;
  offset?: number;
}

export async function listEmails(
  db: D1Database,
  filter: ListEmailsFilter = {},
): Promise<{ items: EmailSummary[]; total: number }> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filter.direction && filter.direction !== "all") {
    conditions.push("direction = ?");
    params.push(filter.direction);
  }
  if (filter.recipient && filter.recipient.trim()) {
    conditions.push("recipient = ?");
    params.push(normalizeAddress(filter.recipient));
  }
  if (filter.unreadOnly) {
    conditions.push("is_read = 0");
  }
  if (filter.otpOnly) {
    conditions.push("otp_code IS NOT NULL");
  }
  if (filter.q && filter.q.trim()) {
    const like = `%${filter.q.trim()}%`;
    conditions.push(
      "(subject LIKE ? OR sender LIKE ? OR sender_name LIKE ? OR recipient LIKE ? OR text_body LIKE ? OR otp_code LIKE ?)",
    );
    params.push(like, like, like, like, like, like);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limit = Math.max(1, Math.min(100, filter.limit ?? 30));
  const offset = Math.max(0, filter.offset ?? 0);

  const countRow = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM emails ${whereSql}`)
    .bind(...params)
    .first<{ cnt: number }>();

  const { results } = await db
    .prepare(
      `SELECT id, recipient, sender, sender_name, subject, text_body, html_body,
              otp_code, message_id, in_reply_to, direction, is_read, raw_size, attachments_json, created_at
       FROM emails ${whereSql}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(...params, limit, offset)
    .all<EmailRecord>();

  return {
    items: (results ?? []).map(toSummary),
    total: Number(countRow?.cnt ?? 0),
  };
}

export async function getEmailById(db: D1Database, id: string): Promise<EmailRecord | null> {
  return db
    .prepare(
      `SELECT id, recipient, sender, sender_name, subject, text_body, html_body,
              otp_code, message_id, in_reply_to, direction, is_read, raw_size, attachments_json, created_at
       FROM emails WHERE id = ? LIMIT 1`,
    )
    .bind(id)
    .first<EmailRecord>();
}

export async function getLatestOtp(
  db: D1Database,
  recipient?: string,
): Promise<EmailSummary | null> {
  let row: EmailRecord | null;
  if (recipient && recipient.trim()) {
    row = await db
      .prepare(
        `SELECT id, recipient, sender, sender_name, subject, text_body, html_body,
                otp_code, message_id, in_reply_to, direction, is_read, raw_size, attachments_json, created_at
         FROM emails
         WHERE otp_code IS NOT NULL AND direction = 'inbound' AND recipient = ?
         ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(normalizeAddress(recipient))
      .first<EmailRecord>();
  } else {
    row = await db
      .prepare(
        `SELECT id, recipient, sender, sender_name, subject, text_body, html_body,
                otp_code, message_id, in_reply_to, direction, is_read, raw_size, attachments_json, created_at
         FROM emails
         WHERE otp_code IS NOT NULL AND direction = 'inbound'
         ORDER BY created_at DESC LIMIT 1`,
      )
      .first<EmailRecord>();
  }
  return row ? toSummary(row) : null;
}

export async function setEmailRead(db: D1Database, id: string, isRead: boolean): Promise<boolean> {
  const res = await db
    .prepare("UPDATE emails SET is_read = ? WHERE id = ?")
    .bind(isRead ? 1 : 0, id)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function markAllRead(db: D1Database, recipient?: string): Promise<number> {
  if (recipient && recipient.trim()) {
    const res = await db
      .prepare("UPDATE emails SET is_read = 1 WHERE is_read = 0 AND recipient = ?")
      .bind(normalizeAddress(recipient))
      .run();
    return res.meta?.changes ?? 0;
  }
  const res = await db.prepare("UPDATE emails SET is_read = 1 WHERE is_read = 0").run();
  return res.meta?.changes ?? 0;
}

export async function deleteEmail(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare("DELETE FROM emails WHERE id = ?").bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function listRecipientStats(
  db: D1Database,
): Promise<Array<{ recipient: string; total: number; unread: number; last_at: number }>> {
  const { results } = await db
    .prepare(
      `SELECT recipient,
              COUNT(*) AS total,
              SUM(CASE WHEN is_read = 0 AND direction = 'inbound' THEN 1 ELSE 0 END) AS unread,
              MAX(created_at) AS last_at
       FROM emails
       WHERE direction = 'inbound'
       GROUP BY recipient
       ORDER BY last_at DESC
       LIMIT 200`,
    )
    .all<{ recipient: string; total: number; unread: number; last_at: number }>();

  return (results ?? []).map((r) => ({
    recipient: r.recipient,
    total: Number(r.total),
    unread: Number(r.unread),
    last_at: Number(r.last_at),
  }));
}

export async function purgeExpiredEmails(db: D1Database, retentionDays: number): Promise<number> {
  const cutoff = Date.now() - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  const res = await db.prepare("DELETE FROM emails WHERE created_at < ?").bind(cutoff).run();
  return res.meta?.changes ?? 0;
}

export async function purgeStaleLoginAttempts(db: D1Database): Promise<number> {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const res = await db
    .prepare("DELETE FROM login_attempts WHERE locked_until < ? AND updated_at < ?")
    .bind(Date.now(), cutoff)
    .run();
  return res.meta?.changes ?? 0;
}
