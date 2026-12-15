export const AVATAR_MAX_SIZE_BYTES = 2 * 1024 * 1024;
export const AVATAR_MAX_SIZE_LABEL = "2 MB";
export const AVATAR_ACCEPT = "image/jpeg,image/png,image/webp";
export const AVATAR_ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export function isAllowedAvatarMimeType(value: string): boolean {
  return (AVATAR_ALLOWED_MIME_TYPES as readonly string[]).includes(value.toLowerCase());
}
