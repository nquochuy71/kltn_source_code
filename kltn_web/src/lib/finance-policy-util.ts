import { ValidationError } from "@/lib/errors";

export type ScoreBand = { lt: number | null; score: number };
export type TierThreshold = { gold: number; silver: number };

export const DENOMINATORS = ["eligible_only", "all_receivable"] as const;
export const POSTBILL_ANCHORS = ["handover_or_invoice", "invoice_date", "dossier_phase1"] as const;
export const WEEKEND_POLICIES = ["same_day", "next_workday"] as const;

export function resolveOverdueAnchor(
  anchor: string,
  dates: { handoffAt?: Date | null; invoiceDate: Date; submittedAt?: Date | null },
): Date {
  if (anchor === "invoice_date") return dates.invoiceDate;
  if (anchor === "dossier_phase1") return dates.submittedAt ?? dates.invoiceDate;
  return dates.handoffAt ?? dates.invoiceDate;
}

export type FinPolicy = {
  commissionThresholdPercent: number;
  commissionDenominator: string;
  commissionVatPercent: number;
  commissionCitPercent: number;
  commissionPrefeePercent: number;
  commissionPrebillGraceDay: number;
  dunningLevel1MaxDay: number;
  dunningLevel2MaxDay: number;
  dunningLevel3MaxDay: number;
  dunningLevel4RequireApproval: boolean;
  overduePostbillAnchor: string;
  overdueMultiInstallmentPerInstallment: boolean;
  overduePaymentTermDays: number;
  reminderCustomerOffsets: number[];
  reminderInternalDaysOfMonth: number[];
  reminderWeekendPolicy: string;
  tierScoreFeePerYear: ScoreBand[];
  tierScoreServiceCount: ScoreBand[];
  tierScoreTenure: ScoreBand[];
  tierThreshold: TierThreshold;
};

export const DEFAULT_FIN_POLICY: FinPolicy = {
  commissionThresholdPercent: 50,
  commissionDenominator: "eligible_only",
  commissionVatPercent: 8,
  commissionCitPercent: 20,
  commissionPrefeePercent: 1,
  commissionPrebillGraceDay: 5,
  dunningLevel1MaxDay: 7,
  dunningLevel2MaxDay: 21,
  dunningLevel3MaxDay: 45,
  dunningLevel4RequireApproval: true,
  overduePostbillAnchor: "handover_or_invoice",
  overdueMultiInstallmentPerInstallment: true,
  overduePaymentTermDays: 15,
  reminderCustomerOffsets: [-7, -3, 0, 3, 7],
  reminderInternalDaysOfMonth: [5, 10, 15, 20, 25],
  reminderWeekendPolicy: "next_workday",
  tierScoreFeePerYear: [{ lt: 20_000_000, score: 0 }, { lt: 50_000_000, score: 4 }, { lt: 100_000_000, score: 7 }, { lt: null, score: 10 }],
  tierScoreServiceCount: [{ lt: 2, score: 0 }, { lt: 3, score: 4 }, { lt: 5, score: 7 }, { lt: null, score: 10 }],
  tierScoreTenure: [{ lt: 1, score: 0 }, { lt: 3, score: 4 }, { lt: 5, score: 7 }, { lt: null, score: 10 }],
  tierThreshold: { gold: 22, silver: 12 },
};

const inRange = (n: number, lo: number, hi: number) => Number.isFinite(n) && n >= lo && n <= hi;

export function validateFinPolicy(p: FinPolicy): void {
  for (const [k, v] of [
    ["Ngưỡng thu tối thiểu", p.commissionThresholdPercent],
    ["VAT mặc định", p.commissionVatPercent],
    ["Thuế suất TNDN", p.commissionCitPercent],
    ["Tỷ lệ phí trừ trước", p.commissionPrefeePercent],
  ] as const) {
    if (!inRange(v, 0, 100)) throw new ValidationError(`${k} phải trong khoảng 0–100%.`);
  }
  if (!inRange(p.commissionPrebillGraceDay, 1, 28)) throw new ValidationError("Ngày ân hạn gán kỳ phải từ 1–28.");
  if (!DENOMINATORS.includes(p.commissionDenominator as (typeof DENOMINATORS)[number])) throw new ValidationError("Mẫu số tính ngưỡng không hợp lệ.");
  if (!POSTBILL_ANCHORS.includes(p.overduePostbillAnchor as (typeof POSTBILL_ANCHORS)[number])) throw new ValidationError("Mốc tính quá hạn không hợp lệ.");
  if (!WEEKEND_POLICIES.includes(p.reminderWeekendPolicy as (typeof WEEKEND_POLICIES)[number])) throw new ValidationError("Quy tắc ngày nghỉ không hợp lệ.");
  if (!(p.dunningLevel1MaxDay >= 0 && p.dunningLevel1MaxDay < p.dunningLevel2MaxDay && p.dunningLevel2MaxDay < p.dunningLevel3MaxDay)) {
    throw new ValidationError("Mốc leo thang phải tăng dần: Mức 1 < Mức 2 < Mức 3.");
  }
  if (p.reminderInternalDaysOfMonth.some((d) => !inRange(d, 1, 31))) throw new ValidationError("Ngày rà nội bộ phải từ 1–31.");
  if (!(p.tierThreshold.silver < p.tierThreshold.gold)) throw new ValidationError("Ngưỡng Tier: Silver phải nhỏ hơn Gold.");
  for (const [label, bands] of [["Phí/năm", p.tierScoreFeePerYear], ["Số dịch vụ", p.tierScoreServiceCount], ["Năm gắn bó", p.tierScoreTenure]] as const) {
    if (!Array.isArray(bands) || bands.length === 0) throw new ValidationError(`Bậc điểm "${label}" không hợp lệ (rỗng).`);
    if (bands.filter((b) => b && b.lt === null).length !== 1) throw new ValidationError(`Bậc điểm "${label}" phải có ĐÚNG 1 bậc cuối "lt": null (phần còn lại).`);
    if (bands.some((b) => !b || (b.lt !== null && !Number.isFinite(b.lt)) || !Number.isFinite(b.score))) throw new ValidationError(`Bậc điểm "${label}" có giá trị không hợp lệ.`);
  }
}

export function scoreBand(value: number, bands: ScoreBand[]): number {
  for (const b of bands) {
    if (b.lt == null || value < b.lt) return b.score;
  }
  return 0;
}

export type Tier = "Gold" | "Silver" | "Bronze";

export function scoreTier(
  pol: Pick<FinPolicy, "tierScoreFeePerYear" | "tierScoreServiceCount" | "tierScoreTenure" | "tierThreshold">,
  input: { feePerYear: number; serviceCount: number; tenureYears: number },
): { score: number; tier: Tier; breakdown: { fee: number; service: number; tenure: number } } {
  const fee = scoreBand(input.feePerYear, pol.tierScoreFeePerYear);
  const service = scoreBand(input.serviceCount, pol.tierScoreServiceCount);
  const tenure = scoreBand(input.tenureYears, pol.tierScoreTenure);
  const score = fee + service + tenure;
  const tier: Tier = score >= pol.tierThreshold.gold ? "Gold" : score >= pol.tierThreshold.silver ? "Silver" : "Bronze";
  return { score, tier, breakdown: { fee, service, tenure } };
}

export function dunningLevel(daysOverdue: number, p: Pick<FinPolicy, "dunningLevel1MaxDay" | "dunningLevel2MaxDay" | "dunningLevel3MaxDay">): 1 | 2 | 3 | 4 {
  if (daysOverdue <= p.dunningLevel1MaxDay) return 1;
  if (daysOverdue <= p.dunningLevel2MaxDay) return 2;
  if (daysOverdue <= p.dunningLevel3MaxDay) return 3;
  return 4;
}

export const DUNNING_LABEL: Record<number, string> = { 1: "Nhắc nhẹ", 2: "Nhắc tăng", 3: "Cảnh báo", 4: "Tạm ngừng" };

export function dunningView(
  daysOverdue: number,
  p: Pick<FinPolicy, "dunningLevel1MaxDay" | "dunningLevel2MaxDay" | "dunningLevel3MaxDay" | "dunningLevel4RequireApproval">,
  isSuspended = false,
): { level: 1 | 2 | 3 | 4; pendingSuspend: boolean } {
  const lvl = dunningLevel(daysOverdue, p);
  if (lvl === 4 && p.dunningLevel4RequireApproval && !isSuspended) return { level: 3, pendingSuspend: true };
  return { level: lvl, pendingSuspend: false };
}
