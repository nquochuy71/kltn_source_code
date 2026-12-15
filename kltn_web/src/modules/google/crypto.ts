import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError } from "@/lib/errors";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

function getEncryptionKey(encodedKey = process.env.GOOGLE_OAUTH_ENCRYPTION_KEY): Buffer {
  if (!encodedKey) {
    throw new AppError(
      "GOOGLE_ENCRYPTION_KEY_MISSING",
      "Thiếu GOOGLE_OAUTH_ENCRYPTION_KEY trong biến môi trường.",
      500,
    );
  }

  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) {
    throw new AppError(
      "GOOGLE_ENCRYPTION_KEY_INVALID",
      "GOOGLE_OAUTH_ENCRYPTION_KEY phải là khóa Base64 tương ứng đúng 32 byte.",
      500,
    );
  }
  return key;
}

export function encryptGoogleSecret(value: string, encodedKey?: string): string {
  const key = getEncryptionKey(encodedKey);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return ["v1", iv.toString("base64"), authTag.toString("base64"), encrypted.toString("base64")].join(".");
}

export function decryptGoogleSecret(payload: string, encodedKey?: string): string {
  const [version, encodedIv, encodedAuthTag, encodedValue] = payload.split(".");
  if (version !== "v1" || !encodedIv || !encodedAuthTag || !encodedValue) {
    throw new AppError("GOOGLE_ENCRYPTED_VALUE_INVALID", "Dữ liệu xác thực Google không hợp lệ.", 500);
  }

  const key = getEncryptionKey(encodedKey);
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(encodedIv, "base64"));
  decipher.setAuthTag(Buffer.from(encodedAuthTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedValue, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
