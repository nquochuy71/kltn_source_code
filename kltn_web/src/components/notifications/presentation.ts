export const notificationCategories = [
  ["all", "Tất cả"], ["tasks", "Công việc & Thuế"], ["leave", "Nhân sự & Phép"],
  ["finance", "Tài chính"], ["crm", "Khách hàng & Hợp đồng"],
] as const;

export function notificationTone(type: string): "error" | "warning" | "success" | "info" {
  if (/STUCK|ESCALAT|REJECT|REVERT|FAILED/.test(type)) return "error";
  if (/OVERDUE|DUE|EXPIR|WARNING/.test(type)) return "warning";
  if (/APPROV|COMPLET|RESOLV|ACTIVAT|SIGNED|PUBLISHED|RECORDED/.test(type)) return "success";
  return "info";
}

export function matchesNotificationCategory(type: string, category: string) {
  const prefixes: Record<string, string[]> = { tasks: ["TASK"], leave: ["LEAVE", "ATTENDANCE", "SHIFT", "TIMEKEEPING"], finance: ["INVOICE", "PAYMENT", "VAT", "FINANCE"], crm: ["CRM", "LEAD", "CONTRACT", "CUSTOMER"] };
  return category === "all" || (prefixes[category] ?? []).some(prefix => type.startsWith(prefix));
}
