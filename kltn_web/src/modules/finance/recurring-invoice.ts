import { addInvoiceVat } from "./invoice-price";

export type RecurringBillingCycle = "THANG" | "QUY" | "NAM";

export type RecurringInvoiceContract = {
  status: string | null;
  contractType: string;
  docType: string;
  billingCycle: string | null;
  effectiveAt: Date | null;
  serviceStartAt: Date | null;
  expireAt: Date | null;
  serviceEndAt: Date | null;
  terminationDate: Date | null;
};

export type RecurringInvoiceEligibility =
  | { eligible: true; cycle: RecurringBillingCycle }
  | { eligible: false; reason: string };

const BUSINESS_TIME_ZONE = "Asia/Ho_Chi_Minh";

function businessYearMonth(date: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "numeric",
  }).formatToParts(date);

  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

function monthIndex(value: { year: number; month: number }): number {
  return value.year * 12 + value.month - 1;
}

export function parseInvoicePeriod(period: string): {
  year: number;
  month: number;
  start: Date;
  end: Date;
} {
  const match = /^(\d{4})-(\d{2})$/.exec(period.trim());
  if (!match) throw new Error("Kỳ hóa đơn không hợp lệ. Định dạng chuẩn là YYYY-MM.");

  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new Error("Tháng của kỳ hóa đơn phải nằm trong khoảng từ 01 đến 12.");
  }

  // Mốc tháng nghiệp vụ theo múi giờ Việt Nam, lưu và so sánh dưới dạng UTC.
  const start = new Date(`${period}-01T00:00:00+07:00`);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextStart = new Date(
    `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+07:00`,
  );

  return { year, month, start, end: new Date(nextStart.getTime() - 1) };
}

export function normalizeRecurringBillingCycle(value: string | null): RecurringBillingCycle | null {
  const normalized = value?.trim().toUpperCase();
  if (normalized === "THANG" || normalized === "MONTHLY") return "THANG";
  if (normalized === "QUY" || normalized === "QUARTERLY") return "QUY";
  if (normalized === "NAM" || normalized === "YEARLY" || normalized === "ANNUAL") return "NAM";
  return null;
}

function earliestDate(values: Array<Date | null>): Date | null {
  return values.reduce<Date | null>((earliest, value) => {
    if (!value) return earliest;
    return !earliest || value < earliest ? value : earliest;
  }, null);
}

function recurringStart(contract: Pick<RecurringInvoiceContract, "serviceStartAt" | "effectiveAt">): Date | null {
  const starts = [contract.serviceStartAt, contract.effectiveAt].filter((date): date is Date => !!date);
  return starts.length ? new Date(Math.max(...starts.map(Number))) : null;
}

export function evaluateRecurringInvoiceEligibility(
  contract: RecurringInvoiceContract,
  period: string,
): RecurringInvoiceEligibility {
  const selectedPeriod = parseInvoicePeriod(period);

  if (contract.status !== "ACTIVE") return { eligible: false, reason: "Hợp đồng không ở trạng thái ACTIVE." };
  if (contract.contractType !== "DINH_KY") return { eligible: false, reason: "Không phải hợp đồng định kỳ." };
  if (contract.docType !== "HOP_DONG") return { eligible: false, reason: "Phụ lục không tự sinh hóa đơn riêng." };

  const cycle = normalizeRecurringBillingCycle(contract.billingCycle);
  if (!cycle) return { eligible: false, reason: "Chu kỳ thanh toán không hỗ trợ hoặc chưa được cấu hình." };

  const startsAt = recurringStart(contract);
  if (!startsAt) return { eligible: false, reason: "Hợp đồng chưa có ngày bắt đầu dịch vụ hoặc ngày hiệu lực." };
  if (startsAt > selectedPeriod.end) return { eligible: false, reason: "Hợp đồng chưa có hiệu lực trong kỳ." };

  const endsAt = earliestDate([contract.terminationDate, contract.serviceEndAt, contract.expireAt]);
  if (endsAt && endsAt < selectedPeriod.start) return { eligible: false, reason: "Hợp đồng đã hết hiệu lực trước kỳ." };

  const startMonth = businessYearMonth(startsAt);
  const selectedMonthIndex = monthIndex({ year: selectedPeriod.year, month: selectedPeriod.month });
  const monthDifference = selectedMonthIndex - monthIndex(startMonth);
  if (monthDifference < 0) return { eligible: false, reason: "Hợp đồng chưa bắt đầu trong kỳ." };

  const intervalMonths = cycle === "THANG" ? 1 : cycle === "QUY" ? 3 : 12;
  if (monthDifference % intervalMonths !== 0) {
    return { eligible: false, reason: `Chưa đến kỳ thanh toán ${cycle}.` };
  }

  return { eligible: true, cycle };
}

export function recurringInvoiceGenerationKey(contractId: string, period: string): string {
  parseInvoicePeriod(period);
  return `RECURRING:${contractId}:${period}`;
}

type RecurringPrice = {
  items?: ReadonlyArray<{ unit: string | null; newVatPercent?: number | null }>;
  recurringNetFee: bigint | null;
  vatPercent: number | null;
  billingCycle?: string | null;
  currency?: string | null;
};

type RecurringAddendum = RecurringPrice & {
  contractType?: string;
  status?: string | null;
  deletedAt?: Date | null;
  serviceStartAt?: Date | null;
  effectiveAt: Date | null;
  signedAt: Date | null;
  expireAt: Date | null;
  serviceEndAt: Date | null;
  terminationDate: Date | null;
  accumulateToParent: boolean;
};

export type RecurringPricingContract = RecurringInvoiceContract & RecurringPrice & {
  children: RecurringAddendum[];
};

function businessDate(date: Date): string {
  return date.toLocaleDateString("en-CA", { timeZone: BUSINESS_TIME_ZONE });
}

/** Only prepare unambiguous, full-cycle prices. Partial periods need human review. */
export function resolveRecurringInvoicePricing(contract: RecurringPricingContract, period: string):
  | { success: true; net: bigint; vat: bigint; gross: bigint; vatPercent: number }
  | { success: false; reason: string } {
  const eligibility = evaluateRecurringInvoiceEligibility(contract, period);
  if (!eligibility.eligible) return { success: false, reason: eligibility.reason };
  const range = parseInvoicePeriod(period);
  const months = eligibility.cycle === "THANG" ? 1 : eligibility.cycle === "QUY" ? 3 : 12;
  const endIndex = range.year * 12 + range.month - 1 + months - 1;
  const lastPeriod = `${Math.floor(endIndex / 12)}-${String(endIndex % 12 + 1).padStart(2, "0")}`;
  const from = businessDate(range.start);
  const to = businessDate(parseInvoicePeriod(lastPeriod).end);
  const startsAt = recurringStart(contract);
  const endsAt = earliestDate([contract.expireAt, contract.serviceEndAt, contract.terminationDate]);
  if ((startsAt && businessDate(startsAt) > from) || (endsAt && businessDate(endsAt) < to)) {
    return { success: false, reason: "Kỳ dịch vụ không trọn kỳ; vui lòng tính phí và tạo nháp thủ công." };
  }
  if (contract.currency && contract.currency !== "VND") return { success: false, reason: "Chỉ hỗ trợ tạo nháp VND." };

  const applicable: Array<{ pricing: RecurringAddendum; from: string }> = [];
  const additions: RecurringAddendum[] = [];
  for (const child of contract.children) {
    if (child.deletedAt || (child.status !== undefined && child.status !== "ACTIVE")) continue;
    const starts = [child.effectiveAt, child.serviceStartAt].filter((d): d is Date => !!d);
    const effectiveAt = starts.length ? new Date(Math.max(...starts.map(Number))) : child.signedAt;
    if (!effectiveAt) return { success: false, reason: "Phụ lục thiếu ngày hiệu lực/ngày ký; cần kiểm tra giá thủ công." };
    const effectiveFrom = businessDate(effectiveAt);
    const ends = earliestDate([child.expireAt, child.serviceEndAt, child.terminationDate]);
    const effectiveTo = ends ? businessDate(ends) : null;
    if (effectiveFrom > to || (effectiveTo && effectiveTo < from)) continue;
    if (child.contractType && child.contractType !== "DINH_KY") return { success: false, reason: "Có phụ lục vụ việc; cần lập chứng từ riêng để tránh thu lặp hàng kỳ." };
    if (effectiveFrom > from || (effectiveTo && effectiveTo < to)) {
      return { success: false, reason: "Có phụ lục thay đổi giữa kỳ; vui lòng kiểm tra và tạo nháp thủ công." };
    }
    if (child.accumulateToParent) additions.push(child);
    else applicable.push({ pricing: child, from: effectiveFrom });
  }
  applicable.sort((a, b) => b.from.localeCompare(a.from));
  if (applicable.length > 1 && applicable[0].from === applicable[1].from) {
    return { success: false, reason: "Có nhiều phụ lục cùng ngày hiệu lực; cần xác định giá áp dụng." };
  }
  const pricing = applicable[0]?.pricing ?? contract;
  if (pricing.currency && pricing.currency !== "VND") return { success: false, reason: "Chỉ hỗ trợ tạo nháp VND." };
  if (pricing.billingCycle && normalizeRecurringBillingCycle(pricing.billingCycle) !== eligibility.cycle) {
    return { success: false, reason: "Chu kỳ phụ lục khác hợp đồng; cần kiểm tra phí mỗi kỳ." };
  }
  const components = [pricing, ...additions];
  if (components.some((component) => component.items?.some((item) =>
    ["Lần", "Gói"].includes(item.unit?.trim() ?? "") ||
    (item.newVatPercent != null && item.newVatPercent !== (component.vatPercent ?? contract.vatPercent))
  ))) {
    return { success: false, reason: "Bảng dịch vụ có dòng vụ việc hoặc thuế suất khác cấu hình; cần lập hóa đơn thủ công." };
  }
  let net = pricing.recurringNetFee;
  if (net == null || net <= 0n || net > 900_000_000_000_000n) {
    return { success: false, reason: "Chưa cấu hình phí mỗi kỳ chưa VAT hợp lệ trên hợp đồng/phụ lục. Không dùng tổng giá trị hợp đồng." };
  }
  const vatPercent = pricing.vatPercent ?? contract.vatPercent;
  if (vatPercent == null || ![0, 5, 8, 10].includes(vatPercent)) return { success: false, reason: "Chưa cấu hình thuế suất hợp lệ." };
  for (const extra of additions) {
    if (extra.currency && extra.currency !== "VND") return { success: false, reason: "Phụ lục bổ sung phải sử dụng VND." };
    if (extra.billingCycle && normalizeRecurringBillingCycle(extra.billingCycle) !== eligibility.cycle) return { success: false, reason: "Chu kỳ phụ lục bổ sung khác hợp đồng; cần tính phí thủ công." };
    if ((extra.vatPercent ?? contract.vatPercent) !== vatPercent) return { success: false, reason: "Các dịch vụ có thuế suất khác nhau; cần lập chứng từ riêng theo thuế suất." };
    if (extra.recurringNetFee == null || extra.recurringNetFee <= 0n) return { success: false, reason: "Phụ lục bổ sung chưa cấu hình phí mỗi kỳ hợp lệ." };
    net += extra.recurringNetFee;
  }
  if (net > 900_000_000_000_000n) return { success: false, reason: "Tổng phí mỗi kỳ vượt phạm vi hỗ trợ." };
  const amounts = addInvoiceVat(net, vatPercent);
  return { success: true, ...amounts, vatPercent };
}
