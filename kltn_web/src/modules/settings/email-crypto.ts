import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError } from "@/lib/errors";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const ENCRYPTED_VALUE_PREFIX = "v1.";

function getEncryptionKey(
  encodedKey = process.env.EMAIL_SETTINGS_ENCRYPTION_KEY,
): Buffer {
  if (!encodedKey) {
    throw new AppError(
      "EMAIL_ENCRYPTION_KEY_MISSING",
      "Thiếu EMAIL_SETTINGS_ENCRYPTION_KEY trong biến môi trường.",
      500,
    );
  }

  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) {
    throw new AppError(
      "EMAIL_ENCRYPTION_KEY_INVALID",
      "EMAIL_SETTINGS_ENCRYPTION_KEY phải là khóa Base64 tương ứng đúng 32 byte.",
      500,
    );
  }
  return key;
}

export function isEncryptedEmailSecret(value: string): boolean {
  return value.startsWith(ENCRYPTED_VALUE_PREFIX);
}

export function isEmailEncryptionConfigured(
  encodedKey = process.env.EMAIL_SETTINGS_ENCRYPTION_KEY,
): boolean {
  return Boolean(encodedKey && Buffer.from(encodedKey, "base64").length === 32);
}

export function encryptEmailSecret(value: string, encodedKey?: string): string {
  const key = getEncryptionKey(encodedKey);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return ["v1", iv.toString("base64"), authTag.toString("base64"), encrypted.toString("base64")].join(".");
}

export function decryptEmailSecret(payload: string, encodedKey?: string): string {
  const [version, encodedIv, encodedAuthTag, encodedValue] = payload.split(".");
  if (version !== "v1" || !encodedIv || !encodedAuthTag || !encodedValue) {
    throw new AppError(
      "EMAIL_ENCRYPTED_VALUE_INVALID",
      "Dữ liệu xác thực email không hợp lệ.",
      500,
    );
  }

  const key = getEncryptionKey(encodedKey);
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(encodedIv, "base64"));
  decipher.setAuthTag(Buffer.from(encodedAuthTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedValue, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
