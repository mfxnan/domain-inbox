/**
 * Extracts verification / OTP codes from email subject & body (Indonesian & English).
 * Designed to maximize precision on real-world OTP emails while avoiding false positives
 * such as years (2020-2039), prices, hex colors, URLs, and HTML markup.
 */

const OTP_KEYWORDS =
  "(?:otp|one[-\\s]?time\\s+(?:password|passcode|code)|verification\\s+code|verify\\s+code|security\\s+code|login\\s+code|sign[-\\s]?in\\s+code|auth(?:entication)?\\s+code|confirmation\\s+code|confirm\\s+code|passcode|pin\\s+code|2fa\\s+code|mfa\\s+code|kode\\s+(?:otp|verifikasi|keamanan|masuk|login|konfirmasi|akses|rahasia)|pin\\s+verifikasi)";

const CONTEXT_PATTERNS: RegExp[] = [
  // "Your verification code is: 123456" / "Kode OTP Anda adalah 123-456" / "OTP: 123 456"
  new RegExp(
    `${OTP_KEYWORDS}\\s*(?:anda|kamu|is|adalah|:|=|-|—)?\\s*(?:is|adalah|:|=|-)?\\s*["'\\[*(\`]?([0-9]{3}[-\\s]?[0-9]{3}|[0-9]{4,8})["'\\]*)\`]?\\b`,
    "i",
  ),
  // "123456 is your verification code" / "123456 adalah kode verifikasi Anda"
  new RegExp(
    `\\b([0-9]{3}[-\\s]?[0-9]{3}|[0-9]{4,8})\\b\\s*(?:is\\s+(?:your|the)|adalah)\\s+${OTP_KEYWORDS}`,
    "i",
  ),
  // "Use code 123456" / "Enter code: 482910" / "Masukkan kode 849201"
  /(?:use|enter|input|masukkan|gunakan)\s+(?:the\s+|this\s+)?(?:code|kode|pin)\s*(?::|is|adalah)?\s*["'\[*(`]?([0-9]{3}[-\s]?[0-9]{3}|[0-9]{4,8})["'\]*)`]?\b/i,
  // Alphanumeric explicit code (e.g. "verification code: A7K9P2", must contain at least 1 digit)
  new RegExp(
    `${OTP_KEYWORDS}\\s*(?::|is|adalah)\\s*["'\\[*(\`]?([A-Z0-9]{6,8})["'\\]*)\`]?\\b`,
    "i",
  ),
];

const SUBJECT_FALLBACK_RE = /\b([0-9]{6}|[0-9]{4})\b/;

const HAS_OTP_HINT_RE = new RegExp(
  `${OTP_KEYWORDS}|\\b(?:verify|verifikasi|confirm|konfirmasi|authenticate|login|sign\\s*in|masuk|reset\\s+password)\\b`,
  "i",
);

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/?(?:p|div|h[1-6]|tr|td|th|li|br|section|article|header|footer|pre|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#?\w+;/g, " ");
}

function stripUrls(text: string): string {
  return text.replace(/https?:\/\/\S+/gi, " ");
}

function normalizeCandidate(raw: string): string | null {
  const cleaned = raw.replace(/[-\s]/g, "").trim().toUpperCase();
  if (cleaned.length < 4 || cleaned.length > 8) return null;
  if (!/\d/.test(cleaned)) return null;
  // Avoid matching plain calendar years like 2024..2039 as 4-digit OTPs
  if (/^20[2-3]\d$/.test(cleaned)) return null;
  // Avoid matching all-same-digit placeholders like 0000 or 999999? Keep real codes like 111111? Better allow except 0000
  if (cleaned === "0000") return null;
  return cleaned;
}

export function extractOtpCode(subject: string, textBody: string, htmlBody = ""): string | null {
  const cleanSubject = stripUrls(subject || "");
  const rawBody = textBody && textBody.trim().length > 0 ? textBody : stripHtml(htmlBody || "");
  const cleanBody = stripUrls(rawBody).replace(/\r\n/g, "\n").slice(0, 12000);

  // 1. Check subject with strong keyword patterns first
  for (const pattern of CONTEXT_PATTERNS) {
    const m = cleanSubject.match(pattern);
    if (m?.[1]) {
      const code = normalizeCandidate(m[1]);
      if (code) return code;
    }
  }

  // 2. Check body with strong keyword patterns
  for (const pattern of CONTEXT_PATTERNS) {
    const m = cleanBody.match(pattern);
    if (m?.[1]) {
      const code = normalizeCandidate(m[1]);
      if (code) return code;
    }
  }

  // 3. Standalone code on its own line inside an email that clearly talks about verification/OTP
  if (HAS_OTP_HINT_RE.test(cleanSubject) || HAS_OTP_HINT_RE.test(cleanBody)) {
    // Check subject standalone 6-digit or 4-digit code (e.g., "482910 - GitHub login")
    const subjMatch = cleanSubject.match(SUBJECT_FALLBACK_RE);
    if (subjMatch?.[1]) {
      const code = normalizeCandidate(subjMatch[1]);
      if (code) return code;
    }

    // Check prominent standalone line in body (very common in transactional OTP emails)
    const lines = cleanBody.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      const standalone = trimmed.match(/^([0-9]{3}[-\s]?[0-9]{3}|[0-9]{4,8})$/);
      if (standalone?.[1]) {
        const code = normalizeCandidate(standalone[1]);
        if (code) return code;
      }
    }
  }

  return null;
}
