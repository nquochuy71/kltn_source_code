import { homNayIso } from "@/lib/date-vn";
import { normalizeAiText } from "./scope-policy";
import { resolveAiBusinessDate } from "./temporal-context";

export const ATTENDANCE_EXPORT_ROW_LIMIT = 4_000;

const DEPARTMENT_CLAUSE = /(?:^|\s|,)(?:ph[oò]ng(?:\s+ban)?|b[ộo]\s+ph[ậa]n)(?:\s*[:=]\s*|\s+)([^\n,;.!?]+)/iu;
const NEXT_FILTER = /(?:^|\s+)(?:ra\s+(?:file|tệp|tep|excel|xlsx|pdf|word|docx)|sang\s+(?:excel|xlsx|pdf|word|docx)|(?:trong|tháng|thang|ngày|ngay|từ|tu|đến|den|theo|chỉ|chi|có|co|xuất|xuat)(?=\s|$)|(?:đi|di)\s+(?:muộn|muon|trễ|tre)(?=\s|$)|(?:đi|di)\s*$)/iu;

export function attendanceDepartmentReference(message: string): string | undefined {
  const clause = DEPARTMENT_CLAUSE.exec(message)?.[1].trim();
  if (!clause) return undefined;
  const quoted = /^["“]([^"”]+)["”]/u.exec(clause);
  if (quoted) return quoted[1].trim();
  const name = clause.split(NEXT_FILTER, 1)[0].trim();
  return name || undefined;
}

export function attendanceRequestDates(message: string, today = homNayIso()): Record<string, string> {
  const text = normalizeAiText(message);
  const range = /(?:^|\s)(?:từ|tu)\s+(.+?)\s+(?:đến|den|tới|toi)\s+(.+)/iu.exec(message);
  if (range) {
    const dateFrom = resolveAiBusinessDate(range[1], today);
    const dateTo = resolveAiBusinessDate(range[2], today);
    if (dateFrom && dateTo) return { dateFrom, dateTo };
    // The model can resolve natural-language ranges. Do not reduce one to its first day.
    return {};
  }

  const explicitDay = /\bngay\s+\d{1,2}\s+thang\b/u.test(text) || /\b\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\b/u.test(message);
  if (explicitDay) {
    const date = resolveAiBusinessDate(message, today);
    return date ? { date } : {};
  }
  const currentMonth = /\bthang\s+(nay|truoc|sau|toi)\b/u.exec(text)?.[1];
  if (currentMonth) {
    const [year, month] = today.split("-").map(Number);
    const offset = currentMonth === "nay" ? 0 : currentMonth === "truoc" ? -1 : 1;
    return { period: new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 7) };
  }
  const isoMonth = /\b(\d{4})-(0?[1-9]|1[0-2])\b/u.exec(message);
  const namedMonths = [...text.matchAll(/\bthang\s+(0?[1-9]|1[0-2])\b(?:\s+(?:nam\s+)?(\d{4})\b|\s+nam\s+(nay|truoc|sau|toi)\b)?/gu)];
  if (namedMonths.length > 1) return {};
  const [namedMonth] = namedMonths;
  const slashMonth = /\b(0?[1-9]|1[0-2])\/(\d{4})\b/u.exec(message);
  const month = isoMonth?.[2] ?? namedMonth?.[1] ?? slashMonth?.[1];
  const yearOffset = namedMonth?.[3] === "truoc" ? -1 : ["sau", "toi"].includes(namedMonth?.[3] ?? "") ? 1 : 0;
  const year = isoMonth?.[1] ?? namedMonth?.[2] ?? slashMonth?.[2] ?? String(Number(today.slice(0, 4)) + yearOffset);
  if (month) return { period: `${year}-${month.padStart(2, "0")}` };

  const date = resolveAiBusinessDate(message, today);
  return date ? { date } : {};
}
