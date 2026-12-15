import { isoToVn } from "@/lib/date-vn";

export const LEAVE_STATUS_LABELS = {
  PENDING: "Chờ duyệt", APPROVED: "Đã duyệt", REJECTED: "Từ chối", WITHDRAWN: "Đã rút", CANCEL_REQUESTED: "Chờ hủy", CANCELLED: "Đã hủy",
};

export const LEAVE_STATUS_FILTERS = [
  { value: "ALL", label: "Tất cả" }, { value: "PENDING", label: "Chờ duyệt" },
  { value: "APPROVED", label: "Đã duyệt" }, { value: "REJECTED", label: "Từ chối" },
  { value: "CANCEL_REQUESTED", label: "Chờ hủy" }, { value: "CANCELLED", label: "Đã hủy" }, { value: "WITHDRAWN", label: "Đã rút" },
] as const;
export type WebLeaveStatusFilter = typeof LEAVE_STATUS_FILTERS[number]["value"];
export const leavePeriodLabel = (period: "FULL_DAY" | "MORNING" | "AFTERNOON") => period === "MORNING" ? "Buổi sáng" : period === "AFTERNOON" ? "Buổi chiều" : "Cả ngày";
export function leaveNotificationSummary(request: {
  label: string; daysCount: number; period: "FULL_DAY" | "MORNING" | "AFTERNOON";
  startDate: string | Date; endDate: string | Date;
}) {
  const dateKey = (value: string | Date) => typeof value === "string" ? value : value.toISOString().slice(0, 10);
  const start = dateKey(request.startDate), end = dateKey(request.endDate);
  const dates = start === end ? isoToVn(start) : `${isoToVn(start)} – ${isoToVn(end)}`;
  return `${request.label} · ${request.daysCount.toLocaleString("vi-VN")} ngày · ${leavePeriodLabel(request.period)} · ${dates}`;
}
export const leaveRequestDetailHref = (id: string, reviewing = false) => `/hr/nghi-phep/${reviewing ? "phe-duyet/" : ""}${encodeURIComponent(id)}`;
