import PostalMime from "postal-mime";
import {
  getSettings,
  insertEmail,
  isRecipientAllowed,
  normalizeAddress,
} from "./db";
import { dispatchNotifications } from "./notify";
import { extractOtpCode } from "./otp";
import { type AppEnv, type EmailAttachmentMeta, type EmailRecord, logEvent } from "./types";

const EMAIL_ADDR_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;

function escapeHtmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "<br />");
}

function stripHeaderCtl(value: string): string {
  return value.replace(/[\r\n\0]+/g, " ").trim();
}

export async function handleInboundEmail(
  message: ForwardableEmailMessage,
  env: AppEnv,
  ctx: ExecutionContext,
): Promise<void> {
  const recipient = normalizeAddress(message.to || "");
  const sender = normalizeAddress(message.from || "");

  const settings = await getSettings(env.DB, env);

  if (settings.receive_mode === "allowlist") {
    const allowed = await isRecipientAllowed(env.DB, recipient);
    if (!allowed) {
      logEvent("info", "email_rejected_allowlist", { recipient, sender });
      message.setReject("Recipient address is not registered in allowlist.");
      return;
    }
  }

  // Buffer raw stream ONCE — ForwardableEmailMessage.raw is single-use
  const rawBuffer = await new Response(message.raw).arrayBuffer();
  const parsed = await PostalMime.parse(rawBuffer);

  const subject = (parsed.subject || message.headers.get("subject") || "(No Subject)").trim();
  const textBody = parsed.text || "";
  const htmlBody = parsed.html || "";
  const senderName = (parsed.from?.name || "").trim();
  const messageId = (parsed.messageId || message.headers.get("message-id") || "").trim();
  const inReplyTo = (parsed.inReplyTo || message.headers.get("in-reply-to") || "").trim();

  const attachments: EmailAttachmentMeta[] = (parsed.attachments || []).map((att) => ({
    filename: att.filename || "attachment",
    mimeType: att.mimeType || "application/octet-stream",
    size: typeof att.content === "string" ? att.content.length : att.content.byteLength,
  }));

  const otpCode = extractOtpCode(subject, textBody, htmlBody);

  const record: EmailRecord = {
    id: crypto.randomUUID(),
    recipient,
    sender,
    sender_name: senderName,
    subject,
    text_body: textBody,
    html_body: htmlBody,
    otp_code: otpCode,
    message_id: messageId,
    in_reply_to: inReplyTo,
    direction: "inbound",
    is_read: 0,
    raw_size: message.rawSize || rawBuffer.byteLength,
    attachments_json: JSON.stringify(attachments),
    created_at: Date.now(),
  };

  await insertEmail(env.DB, record);

  logEvent("info", "email_stored", {
    id: record.id,
    recipient,
    sender,
    hasOtp: Boolean(otpCode),
    rawSize: record.raw_size,
  });

  if (settings.notify_enabled && (!settings.notify_otp_only || Boolean(otpCode))) {
    ctx.waitUntil(dispatchNotifications(env, record));
  }
}

export interface SendEmailInput {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
}

export async function sendOutboundEmail(
  env: AppEnv,
  input: SendEmailInput,
): Promise<{ id: string; record: EmailRecord }> {
  const from = normalizeAddress(stripHeaderCtl(input.from));
  const to = normalizeAddress(stripHeaderCtl(input.to));
  const subject = stripHeaderCtl(input.subject);
  const text = (input.text || "").trim();
  const html = (input.html || "").trim() || `<p>${escapeHtmlText(text)}</p>`;
  const inReplyTo = input.inReplyTo ? stripHeaderCtl(input.inReplyTo) : "";

  if (!EMAIL_ADDR_RE.test(from)) {
    throw new Error("Format alamat pengirim (from) tidak valid.");
  }
  if (!EMAIL_ADDR_RE.test(to)) {
    throw new Error("Format alamat tujuan (to) tidak valid.");
  }
  if (!subject) {
    throw new Error("Subjek email tidak boleh kosong.");
  }
  if (!text) {
    throw new Error("Isi email tidak boleh kosong.");
  }

  const mailDomain = normalizeAddress(env.MAIL_DOMAIN || "");
  if (mailDomain && !from.endsWith(`@${mailDomain}`)) {
    throw new Error(`Alamat pengirim harus menggunakan domain @${mailDomain}.`);
  }

  if (!env.EMAIL || typeof env.EMAIL.send !== "function") {
    throw new Error("Binding Cloudflare Email Sending (EMAIL) belum terkonfigurasi.");
  }

  const headers: Record<string, string> = {};
  if (inReplyTo) {
    headers["In-Reply-To"] = inReplyTo;
    headers["References"] = inReplyTo;
  }

  // Uses Cloudflare Email Sending native EmailMessageBuilder binding API
  await env.EMAIL.send({
    to,
    from,
    subject,
    text,
    html,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
  });

  const record: EmailRecord = {
    id: crypto.randomUUID(),
    recipient: to,
    sender: from,
    sender_name: env.APP_TITLE || "Domain Inbox",
    subject,
    text_body: text,
    html_body: html,
    otp_code: null,
    message_id: "",
    in_reply_to: inReplyTo,
    direction: "outbound",
    is_read: 1,
    raw_size: new TextEncoder().encode(text).byteLength,
    attachments_json: "[]",
    created_at: Date.now(),
  };

  await insertEmail(env.DB, record);
  logEvent("info", "email_sent", { id: record.id, from, to });

  return { id: record.id, record };
}
