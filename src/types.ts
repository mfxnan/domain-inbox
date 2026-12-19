export interface AppSecrets {
  INBOX_PASSWORD?: string;
  SESSION_SECRET?: string;
  API_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  DISCORD_WEBHOOK_URL?: string;
  WEBHOOK_URL?: string;
  WEBHOOK_SECRET?: string;
}

export type AppEnv = Env & AppSecrets;

export type ReceiveMode = "catch_all" | "allowlist";
export type EmailDirection = "inbound" | "outbound";

export interface EmailAttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export interface EmailRecord {
  id: string;
  recipient: string;
  sender: string;
  sender_name: string;
  subject: string;
  text_body: string;
  html_body: string;
  otp_code: string | null;
  message_id: string;
  in_reply_to: string;
  direction: EmailDirection;
  is_read: number;
  raw_size: number;
  attachments_json: string;
  created_at: number;
}

export interface EmailSummary {
  id: string;
  recipient: string;
  sender: string;
  sender_name: string;
  subject: string;
  snippet: string;
  otp_code: string | null;
  direction: EmailDirection;
  is_read: boolean;
  raw_size: number;
  attachment_count: number;
  created_at: number;
}

export interface AllowedAddress {
  address: string;
  label: string;
  enabled: number;
  created_at: number;
}

export interface InboxSettings {
  receive_mode: ReceiveMode;
  retention_days: number;
  notify_enabled: boolean;
  notify_otp_only: boolean;
}

export function logEvent(
  level: "info" | "warn" | "error",
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  });
  if (level === "error") {
    console.error(payload);
  } else if (level === "warn") {
    console.warn(payload);
  } else {
    console.log(payload);
  }
}
