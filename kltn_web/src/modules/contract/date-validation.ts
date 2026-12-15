import { contractDate } from "./lifecycle";

type DateValue = Date | string | null | undefined;
export type ContractDateField = "effectiveAt" | "expireAt" | "serviceStartAt" | "serviceEndAt";
type ContractDates = Record<ContractDateField, DateValue> & { docType: string; contractType: string };

const day = (value: DateValue) => value ? contractDate(value instanceof Date ? value : new Date(value)) : null;
const display = (value: string) => value.split("-").reverse().join("/");

/** Validate relationships between entered dates independently of required fields. */
export function contractDateErrors(contract: ContractDates): Partial<Record<ContractDateField, string>> {
  const errors: Partial<Record<ContractDateField, string>> = {};
  const effective = day(contract.effectiveAt);
  const expiry = day(contract.expireAt);
  const start = contract.docType === "HOP_DONG" && contract.contractType === "DINH_KY" ? day(contract.serviceStartAt) : null;
  const finish = day(contract.serviceEndAt);
  const endLabel = contract.docType === "PHU_LUC" ? "Ngày kết thúc phụ lục" : "Hạn hoàn thành dịch vụ";

  const minimum = effective ?? start;
  if (minimum && expiry && expiry < minimum) {
    errors.expireAt = `Ngày hết hiệu lực phải từ ${display(minimum)} trở đi.`;
  }
  if (start && (!effective || start > effective) && finish && finish < start) {
    errors.serviceEndAt = `${endLabel} không được trước kỳ bắt đầu phục vụ (${display(start)}).`;
  } else if (effective && finish && finish < effective) {
    errors.serviceEndAt = `${endLabel} phải từ ${display(effective)} trở đi.`;
  }
  return errors;
}

/** A planned deadline beyond contract expiry needs review, not an automatic rejection or extension. */
export function contractCompletionWarning(contract: ContractDates): string | null {
  if (contract.docType !== "HOP_DONG" || Object.keys(contractDateErrors(contract)).length) return null;
  const expiry = day(contract.expireAt);
  const finish = day(contract.serviceEndAt);
  return expiry && finish && finish > expiry
    ? `Hạn hoàn thành vượt ngày hết hiệu lực hợp đồng (${display(expiry)}). Kiểm tra lại thời hạn và thỏa thuận với khách hàng.`
    : null;
}
