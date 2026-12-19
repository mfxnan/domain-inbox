import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/index";
import { handleInboundEmail } from "../src/mail";
import type { AppEnv, EmailRecord } from "../src/types";

/**
 * Lightweight in-memory D1 mock tailored for Domain Inbox SQL queries.
 */
function createMockD1() {
  const emails: EmailRecord[] = [];
  const allowlist = new Map<string, { address: string; label: string; enabled: number; created_at: number }>();
  const settings = new Map<string, string>([
    ["receive_mode", "catch_all"],
    ["retention_days", "30"],
    ["notify_enabled", "1"],
    ["notify_otp_only", "0"],
  ]);
  const loginAttempts = new Map<string, { ip: string; failed_count: number; locked_until: number; updated_at: number }>();

  function runQuery(sql: string, params: unknown[]) {
    const q = sql.replace(/\s+/g, " ").trim();

    if (q === "SELECT key, value FROM settings") {
      return {
        results: [...settings.entries()].map(([key, value]) => ({ key, value })),
      };
    }

    if (q.startsWith("INSERT INTO settings")) {
      settings.set(String(params[0]), String(params[1]));
      return { meta: { changes: 1 } };
    }

    if (q.startsWith("SELECT failed_count, locked_until FROM login_attempts")) {
      const row = loginAttempts.get(String(params[0])) ?? null;
      return { first: row ? { failed_count: row.failed_count, locked_until: row.locked_until } : null };
    }

    if (q.startsWith("INSERT INTO login_attempts")) {
      loginAttempts.set(String(params[0]), {
        ip: String(params[0]),
        failed_count: Number(params[1]),
        locked_until: Number(params[2]),
        updated_at: Number(params[3]),
      });
      return { meta: { changes: 1 } };
    }

    if (q.startsWith("DELETE FROM login_attempts WHERE ip = ?")) {
      const existed = loginAttempts.delete(String(params[0]));
      return { meta: { changes: existed ? 1 : 0 } };
    }

    if (q.startsWith("SELECT address FROM allowed_addresses")) {
      const a1 = String(params[0]);
      const a2 = String(params[1]);
      const found = allowlist.get(a1) || allowlist.get(a2);
      return { first: found && found.enabled === 1 ? { address: found.address } : null };
    }

    if (q.startsWith("INSERT INTO allowed_addresses")) {
      allowlist.set(String(params[0]), {
        address: String(params[0]),
        label: String(params[1]),
        enabled: Number(params[2]),
        created_at: Number(params[3]),
      });
      return { meta: { changes: 1 } };
    }

    if (q.startsWith("SELECT address, label, enabled, created_at FROM allowed_addresses")) {
      return { results: [...allowlist.values()] };
    }

    if (q.startsWith("DELETE FROM allowed_addresses")) {
      const ok = allowlist.delete(String(params[0]));
      return { meta: { changes: ok ? 1 : 0 } };
    }

    if (q.startsWith("INSERT INTO emails")) {
      emails.unshift({
        id: String(params[0]),
        recipient: String(params[1]),
        sender: String(params[2]),
        sender_name: String(params[3]),
        subject: String(params[4]),
        text_body: String(params[5]),
        html_body: String(params[6]),
        otp_code: params[7] === null ? null : String(params[7]),
        message_id: String(params[8]),
        in_reply_to: String(params[9]),
        direction: params[10] as "inbound" | "outbound",
        is_read: Number(params[11]),
        raw_size: Number(params[12]),
        attachments_json: String(params[13]),
        created_at: Number(params[14]),
      });
      return { meta: { changes: 1 } };
    }

    if (q.startsWith("SELECT COUNT(*) AS cnt FROM emails")) {
      return { first: { cnt: emails.length } };
    }

    if (q.includes("WHERE otp_code IS NOT NULL")) {
      const targetRecipient = params.length > 0 ? String(params[0]) : null;
      const found = emails.find(
        (e) =>
          e.otp_code !== null &&
          e.direction === "inbound" &&
          (!targetRecipient || e.recipient === targetRecipient),
      );
      return { first: found ?? null };
    }

    if (q.startsWith("SELECT id, recipient, sender") && q.includes("WHERE id = ?")) {
      return { first: emails.find((e) => e.id === String(params[0])) ?? null };
    }

    if (q.startsWith("SELECT id, recipient, sender")) {
      return { results: emails };
    }

    return { results: [], first: null, meta: { changes: 0 } };
  }

  const db = {
    prepare(sql: string) {
      let bound: unknown[] = [];
      const stmt = {
        bind(...args: unknown[]) {
          bound = args;
          return stmt;
        },
        async all<T>() {
          const r = runQuery(sql, bound);
          return { results: (r.results ?? []) as T[], success: true, meta: {} };
        },
        async first<T>() {
          const r = runQuery(sql, bound);
          return (r.first ?? null) as T | null;
        },
        async run() {
          const r = runQuery(sql, bound);
          return { success: true, meta: r.meta ?? { changes: 0 } };
        },
      };
      return stmt;
    },
    async batch(stmts: Array<{ run: () => Promise<unknown> }>) {
      return Promise.all(stmts.map((s) => s.run()));
    },
  };

  return { db: db as unknown as D1Database, emails, settings, allowlist };
}

function createEnv(mockDb: D1Database, sendSpy = vi.fn().mockResolvedValue({ messageId: "msg_1" })): AppEnv {
  return {
    DB: mockDb,
    EMAIL: { send: sendSpy } as unknown as AppEnv["EMAIL"],
    MAIL_DOMAIN: "example.com",
    APP_TITLE: "Domain Inbox",
    RETENTION_DAYS: "30",
    LOCKOUT_MAX_ATTEMPTS: "5",
    LOCKOUT_MINUTES: "15",
    INBOX_PASSWORD: "test-password-123",
    SESSION_SECRET: "0123456789abcdef0123456789abcdef",
    API_KEY: "di_test_api_key_secret",
  };
}

describe("Domain Inbox API & Email Pipeline", () => {
  it("enforces 5-attempt login lockout and allows valid login after reset", async () => {
    const mock = createMockD1();
    const env = createEnv(mock.db);
    const app = createApp();

    for (let i = 1; i <= 4; i++) {
      const res = await app.fetch(
        new Request("https://inbox.example.com/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.7" },
          body: JSON.stringify({ password: "wrong" }),
        }),
        env,
      );
      expect(res.status).toBe(401);
    }

    // 5th attempt triggers lockout (429)
    const lockedRes = await app.fetch(
      new Request("https://inbox.example.com/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.7" },
        body: JSON.stringify({ password: "wrong" }),
      }),
      env,
    );
    expect(lockedRes.status).toBe(429);

    // Different IP can still log in with valid password
    const okRes = await app.fetch(
      new Request("https://inbox.example.com/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.8" },
        body: JSON.stringify({ password: "test-password-123" }),
      }),
      env,
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("set-cookie")).toContain("HttpOnly");
    expect(okRes.headers.get("set-cookie")).toContain("SameSite=Strict");
  });

  it("ingests inbound MIME email, extracts OTP, and serves it via API key", async () => {
    const mock = createMockD1();
    const env = createEnv(mock.db);
    const app = createApp();

    const rawMime = [
      "From: GitHub <noreply@github.com>",
      "To: dev@example.com",
      "Subject: [GitHub] Verification code",
      "Message-ID: <abc@github.com>",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Your verification code is: 904812",
    ].join("\r\n");

    const rawBytes = new TextEncoder().encode(rawMime);
    const message = {
      from: "noreply@github.com",
      to: "dev@example.com",
      headers: new Headers({ subject: "[GitHub] Verification code" }),
      raw: new ReadableStream({
        start(controller) {
          controller.enqueue(rawBytes);
          controller.close();
        },
      }),
      rawSize: rawBytes.byteLength,
      setReject: vi.fn(),
      forward: vi.fn(),
      reply: vi.fn(),
    } as unknown as ForwardableEmailMessage;

    const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext;
    await handleInboundEmail(message, env, ctx);

    expect(mock.emails.length).toBe(1);
    expect(mock.emails[0]?.otp_code).toBe("904812");

    const otpRes = await app.fetch(
      new Request("https://inbox.example.com/api/otp/latest?recipient=dev@example.com", {
        headers: { Authorization: "Bearer di_test_api_key_secret" },
      }),
      env,
    );
    expect(otpRes.status).toBe(200);
    const json = (await otpRes.json()) as { otp_code: string };
    expect(json.otp_code).toBe("904812");
  });

  it("rejects unregistered recipient when in allowlist mode", async () => {
    const mock = createMockD1();
    mock.settings.set("receive_mode", "allowlist");
    const env = createEnv(mock.db);

    const setReject = vi.fn();
    const message = {
      from: "spammer@bad.example",
      to: "unknown@example.com",
      headers: new Headers(),
      raw: new ReadableStream({ start(c) { c.close(); } }),
      rawSize: 0,
      setReject,
      forward: vi.fn(),
      reply: vi.fn(),
    } as unknown as ForwardableEmailMessage;

    const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() } as unknown as ExecutionContext;
    await handleInboundEmail(message, env, ctx);

    expect(setReject).toHaveBeenCalledOnce();
    expect(mock.emails.length).toBe(0);
  });

  it("sends outbound email through Cloudflare Email Sending binding and enforces MAIL_DOMAIN", async () => {
    const mock = createMockD1();
    const sendSpy = vi.fn().mockResolvedValue({ messageId: "out_1" });
    const env = createEnv(mock.db, sendSpy);
    const app = createApp();

    // Reject foreign sender domain
    const badRes = await app.fetch(
      new Request("https://inbox.example.com/api/emails/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer di_test_api_key_secret",
        },
        body: JSON.stringify({
          from: "spoof@other.com",
          to: "user@gmail.com",
          subject: "Hi",
          text: "Hello",
        }),
      }),
      env,
    );
    expect(badRes.status).toBe(400);

    // Accept sender on MAIL_DOMAIN
    const okRes = await app.fetch(
      new Request("https://inbox.example.com/api/emails/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer di_test_api_key_secret",
        },
        body: JSON.stringify({
          from: "support@example.com",
          to: "user@gmail.com",
          subject: "Halo",
          text: "Terima kasih!",
        }),
      }),
      env,
    );
    expect(okRes.status).toBe(201);
    expect(sendSpy).toHaveBeenCalledOnce();
  });
});
