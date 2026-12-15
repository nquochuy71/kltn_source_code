import { z } from "zod";

const OptionalDomainSchema = z.string().trim().max(253).refine(
  (value) => !value || /^(?!-)(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(value),
  "Tên miền Google Workspace không hợp lệ.",
);

export const SaveGoogleOAuthSettingsSchema = z.object({
  projectId: z.string().trim().min(1, "Vui lòng nhập Google Cloud Project ID.").max(191),
  workspaceDomain: OptionalDomainSchema,
  clientId: z.string().trim().min(1, "Vui lòng nhập OAuth Client ID.").max(500),
  clientSecret: z.string().trim().max(1000).optional(),
});

export const GoogleOAuthTokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  token_type: z.string().optional(),
});

export const GoogleUserInfoSchema = z.object({
  email: z.string().email().optional(),
});

export const GoogleMeetSpaceSchema = z.object({
  name: z.string().min(1),
  meetingUri: z.string().url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "meet.google.com";
  }, "Google Meet trả về liên kết không hợp lệ."),
  meetingCode: z.string().optional(),
});

export type SaveGoogleOAuthSettingsInput = z.infer<typeof SaveGoogleOAuthSettingsSchema>;
export type GoogleOAuthTokenResponse = z.infer<typeof GoogleOAuthTokenResponseSchema>;
