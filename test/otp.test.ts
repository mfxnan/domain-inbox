import { describe, expect, it } from "vitest";
import { extractOtpCode } from "../src/otp";

describe("extractOtpCode", () => {
  it("extracts standard English verification code", () => {
    expect(
      extractOtpCode(
        "Your verification code",
        "Hi, your verification code is: 482910. It expires in 10 minutes.",
      ),
    ).toBe("482910");
  });

  it("extracts Indonesian OTP code with dash", () => {
    expect(
      extractOtpCode(
        "Kode OTP Tokopedia",
        "Jangan bagikan kode OTP Anda: 849-201 kepada siapa pun.",
      ),
    ).toBe("849201");
  });

  it("extracts code before keyword", () => {
    expect(
      extractOtpCode(
        "Login confirmation",
        "739204 is your security code for signing in.",
      ),
    ).toBe("739204");
  });

  it("extracts standalone line OTP in verification email HTML", () => {
    expect(
      extractOtpCode(
        "Verify your email",
        "",
        "<div><p>Please verify your email address:</p><h1>551908</h1><p>© 2026 App</p></div>",
      ),
    ).toBe("551908");
  });

  it("does not misidentify calendar years or order promos without OTP context", () => {
    expect(
      extractOtpCode(
        "Promo Akhir Tahun 2026!",
        "Diskon hingga Rp 250000 khusus hari ini. Kunjungi https://shop.example.com/123456",
      ),
    ).toBeNull();
  });
});
