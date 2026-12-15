const QUARTER_MONTHS = new Set([3, 6, 9, 12]);

/// Chuyển đổi billingCycle về dạng chuẩn: "monthly", "quarterly", "yearly", "one_off"
export function normalizeCycle(cycle: string | null | undefined): string {
  if (!cycle) return "monthly";
  const c = cycle.trim().toUpperCase();
  if (c === "THANG" || c === "MONTHLY") return "monthly";
  if (c === "QUY" || c === "QUARTERLY") return "quarterly";
  if (c === "NAM" || c === "YEARLY") return "yearly";
  if (c === "VU_VIEC" || c === "ONE_OFF" || c === "ONEOFF") return "one_off";
  return cycle.trim().toLowerCase();
}

/// Kiểm tra xem 1 template có áp dụng cho chu kỳ billingCycle hay không dựa trên chuỗi appliesWhen
export function appliesToCycle(appliesWhen: string | null | undefined, billingCycle: string | null): boolean {
  if (!appliesWhen || appliesWhen.trim() === "" || appliesWhen === "always") return true;
  const targetCycle = normalizeCycle(billingCycle);
  const allowedCycles = appliesWhen
    .split(/[|,\s]+/)
    .map((p) => normalizeCycle(p));
  return allowedCycles.includes("always") || allowedCycles.includes(targetCycle);
}

export function isTemplateApplicableForPeriod(
  frequency: string | null | undefined,
  periodMonth: number,
  customerTaxPeriod?: string | null,
  yearlyMonth?: number | null,
  billingCycle?: string | null
): boolean {
  if (!frequency) return true;
  const f = frequency.toUpperCase().trim();
  if (f === "THANG" || f === "MONTHLY") return true;
  if (f === "QUY" || f === "QUARTERLY") return QUARTER_MONTHS.has(periodMonth);
  if (f === "NAM" || f === "YEARLY") return periodMonth === (yearlyMonth ?? 12);
  if (f === "THEO_KY_KE_KHAI_KHACH_HANG" || f === "TAX_PERIOD") {
    const tp = (customerTaxPeriod || "THANG").toUpperCase().trim();
    if (tp === "QUY" || tp === "QUARTERLY") {
      return QUARTER_MONTHS.has(periodMonth);
    }
    return true;
  }
  if (f === "VU_VIEC" || f === "ONE_OFF" || f === "ONEOFF") {
    return normalizeCycle(billingCycle) === "one_off";
  }
  return true;
}

export function isSopTemplateEnabled(appliesWhen: string | null, billingCycle: string | null, override?: boolean) {
  return appliesToCycle(appliesWhen, billingCycle) && (override ?? true);
}

export function isStageTemplateApplicable(
  template: { frequencyOverride?: string | null; yearlyMonth?: number | null },
  override: string | null | undefined,
  stageFrequency: string | null,
  billingCycle: string,
  month: number,
  taxPeriod?: string | null,
) {
  const frequency = override ?? template.frequencyOverride ?? stageFrequency ?? billingCycle;
  return isTemplateApplicableForPeriod(frequency, month, taxPeriod, template.yearlyMonth, billingCycle);
}
