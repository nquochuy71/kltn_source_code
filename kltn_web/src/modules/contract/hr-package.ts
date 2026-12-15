export type HrPackage = "payroll" | "insurance" | "combo";
export const HR_PACKAGES: { key: HrPackage; label: string }[] = [
  { key: "payroll", label: "Dịch vụ tính lương" },
  { key: "insurance", label: "Dịch vụ Bảo hiểm" },
  { key: "combo", label: "Trọn gói" },
];

export const HR_EMPLOYEE_RANGES = ["1-5", "6-10", "11-20", "21-30", "31-40", "41-50", "51-60", "61-100", "Trên 100"] as const;
export type HrEmployeeRange = (typeof HR_EMPLOYEE_RANGES)[number];

export const HR_SERVICES = [
  "Tính lương và các khoản trích theo lương hàng tháng",
  "Lập bảng lương, phiếu lương chi tiết cho từng nhân viên",
  "Kê khai, khấu trừ thuế TNCN hàng tháng/quý",
  "Quyết toán thuế TNCN cuối năm",
  "Quản lý, cập nhật hồ sơ nhân sự và hợp đồng lao động",
  "Đăng ký, báo tăng/giảm lao động tham gia BHXH-BHYT-BHTN",
  "Giải quyết chế độ BHXH (ốm đau, thai sản, tai nạn lao động…)",
];

export function hrServiceIndices(pkg: HrPackage): number[] {
  if (pkg === "payroll") return [0, 1, 2, 3, 4];
  if (pkg === "insurance") return [5, 6];
  return [0, 1, 2, 3, 4, 5, 6];
}

export const HR_PRICE_MATRIX: Record<string, Record<HrPackage, number>> = {
  "1-5": { combo: 1_000_000, payroll: 800_000, insurance: 600_000 },
  "6-10": { combo: 2_000_000, payroll: 1_600_000, insurance: 1_200_000 },
  "11-20": { combo: 3_000_000, payroll: 2_400_000, insurance: 1_800_000 },
  "21-30": { combo: 4_000_000, payroll: 3_200_000, insurance: 2_400_000 },
  "31-40": { combo: 5_000_000, payroll: 4_000_000, insurance: 3_000_000 },
  "41-50": { combo: 6_000_000, payroll: 4_800_000, insurance: 3_600_000 },
  "51-60": { combo: 7_000_000, payroll: 5_600_000, insurance: 4_200_000 },
  "61-100": { combo: 10_000_000, payroll: 8_000_000, insurance: 6_000_000 },
  "Trên 100": { combo: 20_000_000, payroll: 16_000_000, insurance: 12_000_000 },
};

export function hrPackagePrice(pkg: HrPackage, range: string): number {
  return HR_PRICE_MATRIX[range]?.[pkg] ?? 0;
}

export function hrPackageItemRows(pkg: HrPackage, range: string): { name: string; unitPrice: string }[] {
  const price = hrPackagePrice(pkg, range);
  return hrServiceIndices(pkg).map((idx, i) => ({ name: HR_SERVICES[idx], unitPrice: i === 0 ? String(price) : "0" }));
}
