import type { Role, ServiceStatus, PipelineStage, OnboardingStatus, TaskStatus } from "@prisma/client";

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: "Chưa bắt đầu",
  IN_PROGRESS: "Đang làm",
  WAITING_DOCS: "Chờ tài liệu",
  REVIEW: "Chờ duyệt QC",
  STUCK: "Vướng mắc",
  DONE: "Hoàn thành",
  SUBMITTED: "Đã duyệt QC",
  DELIVERED: "Đã bàn giao KH",
};

export const TASK_STATUS_COLOR: Record<TaskStatus, string> = {
  TODO: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  IN_PROGRESS: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300",
  WAITING_DOCS: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300",
  REVIEW: "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/30 dark:text-violet-300",
  STUCK: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300",
  DONE: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300",
  SUBMITTED: "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300",
  DELIVERED: "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300",
};

// Nhãn hiển thị tiếng Việt + màu cho trạng thái dịch vụ
export const SERVICE_STATUS_LABEL: Record<ServiceStatus, string> = {
  LEAD: "Mới tiếp nhận",
  REVIEWING: "Đang rà soát hồ sơ",
  ACTIVE: "Đang hoạt động",
  PAUSED: "Tạm ngưng có thời hạn",
  CHURNED: "Ngưng dịch vụ",
  DISSOLVED: "Giải thể",
};

export const SERVICE_STATUS_COLOR: Record<ServiceStatus, string> = {
  LEAD: "border-[var(--status-info)] bg-[var(--status-info)] text-white",
  REVIEWING: "border-[var(--status-reviewing)] bg-[var(--status-reviewing)] text-zinc-950",
  ACTIVE: "border-[var(--status-success)] bg-[var(--status-success)] text-white",
  PAUSED: "border-[var(--status-paused)] bg-[var(--status-paused)] text-zinc-950",
  CHURNED: "border-[var(--status-inactive)] bg-[var(--status-inactive)] text-white",
  DISSOLVED: "border-[var(--status-danger)] bg-[var(--status-danger)] text-white",
};

export const ONBOARDING_STATUS_LABEL: Record<OnboardingStatus, string> = {
  PENDING: "Chờ onboarding",
  COLLECTING: "Đang thu hồ sơ",
  CHECKING: "Đang kiểm tra",
  READY: "Sẵn sàng hoạt động",
  ACTIVE: "Đang hoạt động",
  PAUSED: "Tạm ngưng onboarding",
};

export const ONBOARDING_STATUS_COLOR: Record<OnboardingStatus, string> = {
  PENDING: "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  COLLECTING: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300",
  CHECKING: "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-300",
  READY: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300",
  ACTIVE: "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300",
  PAUSED: "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300",
};

export const PIPELINE_LABEL: Record<PipelineStage, string> = {
  TIEP_CAN: " Tiếp cận",
  TU_VAN: "Tư vấn",
  BAO_GIA: "Báo giá",
  DAM_PHAN: "Đàm phán",
  CHOT: "Chốt",
  ONBOARDING: "Onboarding",
};

// Nhãn hiển thị tiếng Việt cho phân quyền
export const ROLE_LABEL: Record<Role, string> = {
  CEO: "Ban Giám Đốc",
  MANAGER: "Trưởng Bộ Phận",
  ACCOUNTANT: "Kế Toán Dịch Vụ",
  SALES: "Kinh Doanh",
  HR: "Nhân Sự",
  FINANCE: "Kế Toán Nội Bộ",
};

/// Định dạng số tiền gọn (triệu/tỷ) cho dashboard.
export function formatShortCurrency(v: bigint | number | null | undefined): string {
  if (v == null) return "—";
  const n = typeof v === "bigint" ? Number(v) : v;
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + " tỷ";
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(0) + " tr";
  return new Intl.NumberFormat("vi-VN").format(n) + " ₫";
}

/// Định dạng tiền tệ Việt Nam đồng đầy đủ (có dấu cách không ngắt dòng NBSP)
export function formatCurrency(v: bigint | number | null | undefined): string {
  if (v == null) return "—";
  const n = typeof v === "bigint" ? Number(v) : v;
  // NBSP (\u00A0): giữ số & ₫ liền dòng, tránh rớt xuống hàng khi hiển thị
  return new Intl.NumberFormat("vi-VN").format(n) + "\u00A0₫";
}

// Round attendance credits for display only; keep full precision for totals.
export function formatWorkDays(value: number): string {
  return value.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

const VN_TZ = "Asia/Ho_Chi_Minh";

// Định dạng ngày: dd/mm/yyyy (giờ VN, độc lập múi giờ máy chủ/client)
export function formatDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: VN_TZ,
  }).format(date);
}

// Định dạng ngày giờ: dd/mm/yyyy hh:mm (giờ VN)
export function formatDateTime(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  if (isNaN(date.getTime())) return "—";
  const p = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: VN_TZ,
  }).formatToParts(date);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("day")}/${g("month")}/${g("year")} ${g("hour")}:${g("minute")}`;
}

/// Tính số ngày còn lại đến hạn
export function daysUntil(d: Date | string | null | undefined): number | null {
  if (!d) return null;
  const date = typeof d === "string" ? new Date(d) : d;
  const ms = date.getTime() - Date.now();
  return Math.ceil(ms / 86_400_000);
}
