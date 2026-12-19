import { type AppEnv, type EmailRecord, logEvent } from "./types";

const NOTIFY_TIMEOUT_MS = 8000;

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

async function signPayloadHex(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sendTelegram(env: AppEnv, email: EmailRecord): Promise<void> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chatId) return;

  const snippet = truncate(email.text_body || email.subject, 240);
  const lines = [
    email.otp_code
      ? `🔑 <b>OTP Masuk:</b> <code>${escapeHtml(email.otp_code)}</code>`
      : `📩 <b>Email Baru Masuk</b>`,
    `<b>Ke:</b> <code>${escapeHtml(email.recipient)}</code>`,
    `<b>Dari:</b> ${escapeHtml(email.sender_name ? `${email.sender_name} <${email.sender}>` : email.sender)}`,
    `<b>Subjek:</b> ${escapeHtml(truncate(email.subject, 140))}`,
    "",
    escapeHtml(snippet),
  ];

  const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join("\n"),
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
    signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
  });

  if (!resp.ok) {
    logEvent("warn", "notify_telegram_failed", { status: resp.status, emailId: email.id });
  }
}

async function sendDiscord(env: AppEnv, email: EmailRecord): Promise<void> {
  const webhookUrl = env.DISCORD_WEBHOOK_URL?.trim();
  if (!webhookUrl) return;

  const snippet = truncate(email.text_body || email.subject, 300);
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: "To", value: `\`${email.recipient}\``, inline: true },
    { name: "From", value: truncate(email.sender, 120), inline: true },
  ];
  if (email.otp_code) {
    fields.unshift({ name: "OTP Code", value: `\`${email.otp_code}\``, inline: false });
  }

  const resp = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      embeds: [
        {
          title: truncate(email.subject || "(No Subject)", 200),
          description: snippet || "(empty body)",
          color: email.otp_code ? 0x10b981 : 0x3b82f6,
          fields,
          timestamp: new Date(email.created_at).toISOString(),
        },
      ],
    }),
    signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
  });

  if (!resp.ok) {
    logEvent("warn", "notify_discord_failed", { status: resp.status, emailId: email.id });
  }
}

async function sendGenericWebhook(env: AppEnv, email: EmailRecord): Promise<void> {
  const webhookUrl = env.WEBHOOK_URL?.trim();
  if (!webhookUrl) return;

  const payload = JSON.stringify({
    event: email.otp_code ? "email.otp" : "email.received",
    id: email.id,
    recipient: email.recipient,
    sender: email.sender,
    sender_name: email.sender_name,
    subject: email.subject,
    otp_code: email.otp_code,
    snippet: truncate(email.text_body, 300),
    created_at: email.created_at,
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "DomainInbox-Worker/1.0",
  };
  const secret = env.WEBHOOK_SECRET?.trim();
  if (secret) {
    headers["X-Inbox-Signature"] = `sha256=${await signPayloadHex(secret, payload)}`;
  }

  const resp = await fetch(webhookUrl, {
    method: "POST",
    headers,
    body: payload,
    signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
  });

  if (!resp.ok) {
    logEvent("warn", "notify_webhook_failed", { status: resp.status, emailId: email.id });
  }
}

export async function dispatchNotifications(env: AppEnv, email: EmailRecord): Promise<void> {
  const tasks = [
    sendTelegram(env, email),
    sendDiscord(env, email),
    sendGenericWebhook(env, email),
  ];

  const results = await Promise.allSettled(tasks);
  for (const r of results) {
    if (r.status === "rejected") {
      logEvent("warn", "notify_dispatch_error", {
        emailId: email.id,
        error: r.reason instanceof Error ? r.reason.message : String(r.reason),
      });
    }
  }
}
