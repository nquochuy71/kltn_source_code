export async function confirmServiceWarning<T extends { serviceWarning?: string }>(
  save: (confirmation?: string) => Promise<T>,
  confirm: (warning: string) => boolean | Promise<boolean> = (warning) => window.confirm(`${warning}\n\nBạn có muốn tiếp tục?`),
): Promise<T & { cancelled?: boolean }> {
  const result = await save();
  if (!result.serviceWarning) return result;
  // Older action responses used Error.message, which includes the technical prefix.
  const warning = result.serviceWarning.replace(/^VALIDATION:\s*/, "");
  if (!await confirm(warning)) return { ...result, cancelled: true };
  return save(warning);
}

export function withServiceConfirmation(formData: FormData, confirmation?: string) {
  if (confirmation) formData.set("confirmedServiceWarning", confirmation);
  return formData;
}
