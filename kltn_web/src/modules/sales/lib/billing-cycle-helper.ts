/**
 * Helper chuẩn hóa và suy luận thông minh Chu kỳ tính phí (Billing Cycle)
 * và Tần suất công việc (Work Frequency) cho dịch vụ.
 *
 * Nghiệp vụ Kế toán - Thuế:
 * - Gói Kế toán theo quý:
 *   + Chu kỳ thu phí (billingCycle): "QUY" (Thu tiền & xuất hóa đơn 3 tháng/lần).
 *   + Tần suất công việc (workFrequency): "THANG" (Kế toán vẫn phải thu thập,
 *     kiểm tra hóa đơn đầu vào/đầu ra và hạch toán chứng từ 2 tháng đầu, tháng cuối quý lập tờ khai).
 */

export type BillingCycleType = "THANG" | "QUY" | "NAM" | "VU_VIEC";

export interface CatalogItemDetails {
  id?: string;
  code?: string;
  name?: string;
  category?: string;
  billingCycles?: string[];
  unit?: string | null;
  serviceType?: string;
  taxPeriodType?: string;
}

/**
 * Suy luận chu kỳ tính phí chuẩn (billingCycle) đa tầng:
 * Ưu tiên: Danh mục catalog -> Tên dịch vụ -> Kỳ thuế Lead -> billingType -> Fallback.
 */
export function inferBillingCycle({
  serviceName = "",
  catalogItem = null,
  leadTaxPeriod = null,
  existingBillingType = null,
}: {
  serviceName?: string;
  catalogItem?: CatalogItemDetails | null;
  leadTaxPeriod?: string | null;
  existingBillingType?: string | null;
}): BillingCycleType {
  const normName = serviceName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // 1. Kiểm tra mã hoặc cấu hình của Danh mục dịch vụ (ServiceCatalog)
  if (catalogItem) {
    const code = (catalogItem.code || "").toUpperCase();
    const unit = (catalogItem.unit || "").toLowerCase();
    const taxPeriodType = (catalogItem.taxPeriodType || "").toUpperCase();
    const cycles = catalogItem.billingCycles || [];

    if (cycles.includes("QUY") || code.includes("QUY") || taxPeriodType === "QUARTERLY" || unit.includes("quy")) {
      return "QUY";
    }
    if (cycles.includes("NAM") || code.includes("NAM") || taxPeriodType === "YEARLY" || unit.includes("nam")) {
      return "NAM";
    }
    if (cycles.includes("THANG") || code.includes("THANG") || taxPeriodType === "MONTHLY" || unit.includes("thang")) {
      return "THANG";
    }
    if (catalogItem.serviceType === "ONEOFF" || code.startsWith("PL-") || code.startsWith("GP-")) {
      return "VU_VIEC";
    }
  }

  // 2. Nhận diện trực tiếp qua từ khóa trong tên dịch vụ
  if (normName.includes("theo quy") || normName.includes("hang quy") || normName.includes("dinh ky quy")) {
    return "QUY";
  }
  if (normName.includes("theo thang") || normName.includes("hang thang") || normName.includes("dinh ky thang")) {
    return "THANG";
  }
  if (normName.includes("theo nam") || normName.includes("hang nam") || normName.includes("dinh ky nam") || normName.includes("quyet toan nam")) {
    return "NAM";
  }
  if (
    normName.includes("thanh lap") ||
    normName.includes("giai the") ||
    normName.includes("thay doi") ||
    normName.includes("chu ky so") ||
    normName.includes("hoa don dien tu") ||
    normName.includes("khoi tao") ||
    normName.includes("vu viec")
  ) {
    return "VU_VIEC";
  }

  // 3. Nếu là dịch vụ kế toán/thuế trọn gói: đối soát với Kỳ kê khai thuế của Lead (leadTaxPeriod)
  const isAccountingPackage =
    normName.includes("ke toan") ||
    normName.includes("thue") ||
    normName.includes("bao cao thue") ||
    normName.includes("dai ly thue");

  if (isAccountingPackage && leadTaxPeriod) {
    const tp = leadTaxPeriod.toUpperCase().trim();
    if (tp === "QUY" || tp === "QUARTERLY") {
      return "QUY";
    }
    if (tp === "THANG" || tp === "MONTHLY") {
      return "THANG";
    }
  }

  // 4. Nếu có existingBillingType rõ ràng (không phải ONEOFF vô căn cứ)
  if (existingBillingType === "DINH_KY_QUY") return "QUY";
  if (existingBillingType === "DINH_KY_NAM") return "NAM";
  if (existingBillingType === "DINH_KY_THANG") return "THANG";
  if (existingBillingType === "VU_VIEC" || existingBillingType === "KHOI_TAO") return "VU_VIEC";

  // 5. Mặc định cho gói kế toán nếu chưa rõ là Tháng; dịch vụ khác là Vụ việc
  if (isAccountingPackage) {
    return "THANG";
  }

  return "VU_VIEC";
}

/**
 * Xác định tần suất thực hiện công việc (workFrequency) trong CSDL:
 * - Đối với gói Kế toán theo quý ("QUY"):
 *   Tần suất công việc bắt buộc là "THANG" để hệ thống quản lý công việc (Task Scheduler)
 *   vẫn quét và giao việc thu thập chứng từ hóa đơn 2 tháng đầu, và giao việc nộp tờ khai ở tháng 3!
 */
export function determineWorkFrequency(billingCycle: BillingCycleType | string, serviceName = ""): string {
  const normName = serviceName.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const isAccounting =
    normName.includes("ke toan") ||
    normName.includes("thue") ||
    normName.includes("bao cao thue");

  if (billingCycle === "QUY") {
    // Dịch vụ kế toán theo quý: công việc làm theo THANG (2 tháng đầu chứng từ, tháng 3 báo cáo)
    return "THANG";
  }

  if (billingCycle === "NAM") {
    return isAccounting ? "THANG" : "NAM";
  }

  if (billingCycle === "THANG") {
    return "THANG";
  }

  return "VU_VIEC";
}

/**
 * Hiển thị nhãn chu kỳ thân thiện với người dùng
 */
export function formatBillingCycleOption(cycle: string): string {
  switch (cycle) {
    case "QUY":
      return "Hàng quý (3 tháng/lần)";
    case "THANG":
      return "Hàng tháng (1 tháng/lần)";
    case "NAM":
      return "Hàng năm (1 năm/lần)";
    case "VU_VIEC":
      return "Vụ việc (1 lần)";
    default:
      return cycle;
  }
}
