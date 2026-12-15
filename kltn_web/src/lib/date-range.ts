// Khoảng thời gian nhanh chuẩn kế toán (theo lịch VN, GMT+7): Tháng này / Quý này / Năm này.
// Trả {gte, lt} (UTC instant) để dùng trực tiếp trong Prisma DateTimeFilter.
const VN = 7 * 60 * 60 * 1000;

/// Nửa đêm VN của ngày y/m/d → instant UTC.
function vnMidnight(y: number, m: number, d: number): Date {
  return new Date(Date.UTC(y, m, d) - VN);
}

export type DateRange = { gte: Date; lt: Date };

export function periodRange(key: string | null | undefined): DateRange | null {
  const v = new Date(Date.now() + VN); // "bây giờ" theo lịch VN
  const y = v.getUTCFullYear();
  const m = v.getUTCMonth();
  switch (key) {
    case "day":
      return { gte: vnMidnight(y, m, v.getUTCDate()), lt: vnMidnight(y, m, v.getUTCDate() + 1) };
    case "month":
      return { gte: vnMidnight(y, m, 1), lt: vnMidnight(y, m + 1, 1) };
    case "quarter": {
      const q = Math.floor(m / 3) * 3;
      return { gte: vnMidnight(y, q, 1), lt: vnMidnight(y, q + 3, 1) };
    }
    case "year":
      return { gte: vnMidnight(y, 0, 1), lt: vnMidnight(y + 1, 0, 1) };
    default:
      return null;
  }
}

export const PERIOD_QUICK = [
  { v: "day", label: "Ngày" },
  { v: "month", label: "Tháng này" },
  { v: "quarter", label: "Quý này" },
  { v: "year", label: "Năm này" },
];
export const PERIOD_LABEL: Record<string, string> = {
  day: "Hôm nay",
  month: "Tháng này",
  quarter: "Quý này",
  year: "Năm này",
};
