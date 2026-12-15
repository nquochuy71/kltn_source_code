/**
 * Tiện ích và định nghĩa chuẩn cho bộ lọc công việc KLTN (Task 2.1)
 */

export type CategoryOption = {
  id?: string;
  code: string;
  name: string;
};

export const STANDARD_SERVICE_CATEGORIES: CategoryOption[] = [
  { code: "ACC", name: "Kế toán thuế" },
  { code: "LEG", name: "Pháp lý doanh nghiệp" },
  { code: "HR", name: "BHXH - Lao động" },
];

export const DUE_LABEL: Record<string, string> = {
  today: "Hôm nay",
  next7: "7 ngày tới",
  overdue: "Quá hạn",
  day: "Hôm nay",
  month: "Tháng này",
  quarter: "Quý này",
  year: "Năm này",
};

/**
 * Sinh danh sách các kỳ kê khai tiêu chuẩn (Tháng này, Tháng trước, Quý này, Quý trước)
 * phục vụ luồng công việc kế toán thuế.
 */
export function getStandardPeriods(refDate = new Date()): { value: string; label: string }[] {
  const year = refDate.getFullYear();
  const month = refDate.getMonth() + 1; // 1-12
  const curQuarter = Math.ceil(month / 3);

  const curMonthStr = `${year}-${String(month).padStart(2, "0")}`;

  const prevMonthDate = new Date(year, month - 2, 1);
  const prevMonthStr = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, "0")}`;

  const curQuarterStr = `${year}-Q${curQuarter}`;

  let prevQuarterYear = year;
  let prevQuarter = curQuarter - 1;
  if (prevQuarter === 0) {
    prevQuarter = 4;
    prevQuarterYear = year - 1;
  }
  const prevQuarterStr = `${prevQuarterYear}-Q${prevQuarter}`;

  return [
    { value: curMonthStr, label: `Tháng này (${curMonthStr})` },
    { value: prevMonthStr, label: `Tháng trước (${prevMonthStr})` },
    { value: curQuarterStr, label: `Quý này (${curQuarterStr})` },
    { value: prevQuarterStr, label: `Quý trước (${prevQuarterStr})` },
  ];
}
