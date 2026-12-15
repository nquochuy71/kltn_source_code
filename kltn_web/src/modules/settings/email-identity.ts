import { z } from "zod";

export const DEFAULT_EMAIL_FROM_NAME = "Dịch vụ Kế toán Thuế";
export const EmailAddressSchema = z.string().trim().email();

export function parseEmailSenderIdentity(value?: string): {
  fromEmail: string;
  fromName: string;
} | null {
  const raw = value?.trim();
  if (!raw) return null;

  const formatted = /^(.*?)\s*<([^<>]+)>$/.exec(raw);
  const fromEmail = formatted?.[2]?.trim() || raw;
  const parsedEmail = EmailAddressSchema.safeParse(fromEmail);
  if (!parsedEmail.success) return null;

  return {
    fromEmail: parsedEmail.data,
    fromName: formatted?.[1]?.trim() || DEFAULT_EMAIL_FROM_NAME,
  };
}
