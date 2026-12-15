import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptEmailSecret,
  encryptEmailSecret,
  isEmailEncryptionConfigured,
  isEncryptedEmailSecret,
} from "../email-crypto";

describe("Email credential encryption", () => {
  it("mã hóa và giải mã API Key bằng AES-256-GCM", () => {
    const encryptionKey = randomBytes(32).toString("base64");
    const encrypted = encryptEmailSecret("re_secret_api_key", encryptionKey);

    expect(isEncryptedEmailSecret(encrypted)).toBe(true);
    expect(encrypted).not.toContain("re_secret_api_key");
    expect(decryptEmailSecret(encrypted, encryptionKey)).toBe("re_secret_api_key");
  });

  it("từ chối khóa mã hóa không đủ 32 byte", () => {
    const invalidKey = Buffer.from("too-short").toString("base64");

    expect(() => encryptEmailSecret("re_secret", invalidKey)).toThrow(/32 byte/);
  });

  it("không nhận dữ liệu thô là secret đã mã hóa", () => {
    expect(isEncryptedEmailSecret("re_plaintext_legacy_key")).toBe(false);
  });

  it("chỉ xác nhận khóa mã hóa Base64 đủ 32 byte", () => {
    expect(isEmailEncryptionConfigured(randomBytes(32).toString("base64"))).toBe(true);
    expect(isEmailEncryptionConfigured(Buffer.from("too-short").toString("base64"))).toBe(false);
    expect(isEmailEncryptionConfigured(undefined)).toBe(false);
  });
});
