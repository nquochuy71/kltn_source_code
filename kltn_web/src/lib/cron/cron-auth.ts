import crypto from "crypto";

/**
 * Timing-safe secret comparison for Cron API endpoints
 */
export function verifyCronSecret(requestSecret: string | null | undefined): boolean {
  const envSecret = process.env.CRON_SECRET;
  if (!envSecret || !requestSecret) {
    return false;
  }

  const requestBuffer = Buffer.from(requestSecret);
  const envBuffer = Buffer.from(envSecret);

  if (requestBuffer.length !== envBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(requestBuffer, envBuffer);
}
