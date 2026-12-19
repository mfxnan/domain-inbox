import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  extractCookie,
  getTrustedClientIp,
  SESSION_COOKIE_NAME,
  timingSafeStringEqual,
  verifyCsrfForSession,
  verifySessionToken,
} from "../src/auth";

describe("auth crypto & helpers", () => {
  it("compares strings in constant time", async () => {
    expect(await timingSafeStringEqual("super-secret", "super-secret")).toBe(true);
    expect(await timingSafeStringEqual("super-secret", "super-secreT")).toBe(false);
    expect(await timingSafeStringEqual("short", "much-longer-secret")).toBe(false);
  });

  it("creates and verifies HMAC-SHA256 session tokens", async () => {
    const secret = "0123456789abcdef0123456789abcdef";
    const token = await createSessionToken(secret, 1_700_000_000);
    expect(await verifySessionToken(token, secret, 1_700_000_100)).toBe(true);
    expect(await verifySessionToken(token, "wrong-secret-0123456789abcdef", 1_700_000_100)).toBe(false);
    // Expired after 7 days
    expect(await verifySessionToken(token, secret, 1_700_000_000 + 8 * 86400)).toBe(false);
  });

  it("extracts session cookie safely", () => {
    expect(extractCookie(`foo=1; ${SESSION_COOKIE_NAME}=abc.def; bar=2`, SESSION_COOKIE_NAME)).toBe(
      "abc.def",
    );
    expect(extractCookie("foo=1", SESSION_COOKIE_NAME)).toBeNull();
  });

  it("trusts CF-Connecting-IP over spoofable X-Forwarded-For", () => {
    const req = new Request("https://inbox.example.com/api/auth/login", {
      headers: {
        "x-forwarded-for": "1.2.3.4",
        "cf-connecting-ip": "203.0.113.9",
      },
    });
    expect(getTrustedClientIp(req)).toBe("203.0.113.9");
  });

  it("validates same-origin + custom header CSRF protection", () => {
    const good = new Request("https://inbox.example.com/api/emails/1", {
      method: "DELETE",
      headers: {
        origin: "https://inbox.example.com",
        "x-requested-with": "DomainInbox",
      },
    });
    expect(verifyCsrfForSession(good)).toBe(true);

    const badOrigin = new Request("https://inbox.example.com/api/emails/1", {
      method: "DELETE",
      headers: {
        origin: "https://evil.example",
        "x-requested-with": "DomainInbox",
      },
    });
    expect(verifyCsrfForSession(badOrigin)).toBe(false);

    const missingHeader = new Request("https://inbox.example.com/api/emails/1", {
      method: "DELETE",
      headers: { origin: "https://inbox.example.com" },
    });
    expect(verifyCsrfForSession(missingHeader)).toBe(false);
  });
});
