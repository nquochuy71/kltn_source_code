export const preferenceCategories = ["tasks", "crm", "finance", "hr", "system"] as const;
export type PreferenceCategory = typeof preferenceCategories[number];
export function notificationCategory(type: string): PreferenceCategory {
  if (/^TASK/.test(type)) return "tasks";
  if (/^(CRM|LEAD|CONTRACT|CUSTOMER)/.test(type)) return "crm";
  if (/^(INVOICE|PAYMENT|VAT|FINANCE|BANK_TRANSFER)/.test(type)) return "finance";
  if (/^(LEAVE|ATTENDANCE|TIMEKEEPING|SHIFT|HR)/.test(type)) return "hr";
  return "system";
}
export function notificationPriority(type: string) {
  return /STUCK|ESCALAT|REVIEW|APPROV|REJECT|REVERT|SECURITY/.test(type) ? 1 : 2;
}
// Covers historical rows whose priority defaults to P2 after the additive migration.
export const criticalPrefixes = ["TASK_STUCK", "TASK_ESCALATED", "TASK_SUBMITTED", "TASK_REVERTED", "LEAVE", "SECURITY"];
