import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptAiSecret, encryptAiSecret } from "../crypto";

describe("AI API key encryption", () => {
  it("mã hóa và giải mã bằng AES-256-GCM", () => {
    const key = randomBytes(32).toString("base64");
    const encrypted = encryptAiSecret("secret-api-key", key);

    expect(encrypted).not.toContain("secret-api-key");
    expect(decryptAiSecret(encrypted, key)).toBe("secret-api-key");
  });

  it("từ chối khóa mã hóa không đủ 32 byte", () => {
    expect(() => encryptAiSecret("secret", Buffer.from("short").toString("base64"))).toThrow(
      "AI_SETTINGS_ENCRYPTION_KEY phải là khóa Base64 tương ứng đúng 32 byte.",
    );
  });
});
