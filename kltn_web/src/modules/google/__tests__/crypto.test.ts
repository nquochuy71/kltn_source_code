import { describe, expect, it } from "vitest";
import { decryptGoogleSecret, encryptGoogleSecret } from "../crypto";

const TEST_KEY = Buffer.alloc(32, 7).toString("base64");

describe("Google OAuth secret encryption", () => {
  it("mã hóa bằng AES-256-GCM và giải mã đúng dữ liệu", () => {
    const encrypted = encryptGoogleSecret("google-secret", TEST_KEY);

    expect(encrypted).not.toContain("google-secret");
    expect(decryptGoogleSecret(encrypted, TEST_KEY)).toBe("google-secret");
  });

  it("từ chối khóa không đủ 32 byte", () => {
    expect(() => encryptGoogleSecret("secret", Buffer.alloc(16).toString("base64"))).toThrow(
      /32 byte/,
    );
  });
});
