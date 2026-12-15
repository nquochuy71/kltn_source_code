import { homNayIso, isoToVn, ngayHopLe } from "@/lib/date-vn";
import { normalizeAiText } from "./scope-policy";

const ISO_DATE_IN_TEXT = /(?:^|\D)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=\D|$)/;
const VN_DATE_IN_TEXT = /(?:^|\D)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?=\D|$)/;

function toIsoDate(year: number, month: number, day: number): string | null {
  if (!ngayHopLe(year, month, day)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseExplicitDate(message: string): string | null {
  const isoMatch = ISO_DATE_IN_TEXT.exec(message);
  if (isoMatch) {
    return toIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
  }

  const vnMatch = VN_DATE_IN_TEXT.exec(message);
  if (vnMatch) {
    return toIsoDate(Number(vnMatch[3]), Number(vnMatch[2]), Number(vnMatch[1]));
  }
  return null;
}

function addIsoDays(referenceDate: string, offset: number): string {
  const [year, month, day] = referenceDate.split("-").map(Number);
  if (!ngayHopLe(year, month, day)) return homNayIso();
  const value = new Date(Date.UTC(year, month - 1, day));
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

/**
 * Chuẩn hóa biểu thức ngày phổ biến thành ngày nghiệp vụ Việt Nam. Ngày cụ thể
 * luôn được ưu tiên; cụm mơ hồ như "hôm trước" được để lại cho bước hỏi rõ.
 */
export function resolveAiBusinessDate(
  message: string,
  referenceDate = homNayIso(),
): string | null {
  const explicitDate = parseExplicitDate(message);
  if (explicitDate) return explicitDate;

  const normalized = normalizeAiText(message);
  const relativeRules: ReadonlyArray<{ pattern: RegExp; offset: number }> = [
    { pattern: /\b(?:hom kia)\b/, offset: -2 },
    { pattern: /\b(?:hom qua|ngay hom qua)\b/, offset: -1 },
    { pattern: /\b(?:hom nay|ngay hom nay|trong ngay hom nay|hien tai|ngay hien tai|bay gio)\b/, offset: 0 },
    { pattern: /\b(?:ngay mai)\b/, offset: 1 },
    { pattern: /\b(?:ngay kia)\b/, offset: 2 },
  ];
  const matched = relativeRules.find(({ pattern }) => pattern.test(normalized));
  return matched ? addIsoDays(referenceDate, matched.offset) : null;
}

export function buildAiTemporalInstruction(referenceDate = homNayIso()): string {
  return [
    "Ngữ cảnh thời gian do backend cung cấp:",
    `- Ngày hiện tại theo Asia/Ho_Chi_Minh là ${referenceDate} (${isoToVn(referenceDate)}).`,
    "- Khi tool trả ngày hoặc thời gian, phải giữ nguyên giá trị từ tool; không tự suy đoán hoặc thay thế bằng ngày khác.",
  ].join("\n");
}
