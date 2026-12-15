import "server-only";
import { z } from "zod";
import { VIETNAM_TAX_CODE_REGEX } from "./tax-validator";

export interface TaxPayerDetails {
  orgType?: string;
  taxID: string;
  name: string;
  address: string;
  taxDepartment: string;
  status: string;
  updatedAt?: string;
  legalRep?: string;
}

type TaxPayerLookupResult =
  | { success: true; data: TaxPayerDetails; warning?: string }
  | { success: false; error: string; notFound?: boolean };

const lookupCodeSchema = z.string().trim().regex(VIETNAM_TAX_CODE_REGEX);
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";

/** Public tax information only. Callers enforce their own module's permissions. */
export async function fetchTaxPayer(taxCode: unknown): Promise<TaxPayerLookupResult> {
  const parsed = lookupCodeSchema.safeParse(taxCode);
  if (!parsed.success) return { success: false, error: "Mã số thuế hoặc số định danh sai định dạng." };
  const code = parsed.data.replace("-", "");
  try {
    const response = await fetch(`https://api.xinvoice.vn/gdt-api/tax-payer/${code}`, {
      method: "GET", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return response.status === 404
      ? { success: false, error: "Không tìm thấy Người nộp thuế trên Cổng thông tin Tổng cục Thuế", notFound: true }
      : { success: false, error: `Cổng tra cứu trả về mã lỗi: ${response.status}` };

    const json: unknown = await response.json();
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      return { success: false, error: "Dữ liệu trả về từ cổng tra cứu không hợp lệ" };
    }
    const raw = json as Record<string, unknown>;
    const data: TaxPayerDetails = {
      orgType: text(raw.orgType), taxID: text(raw.taxID) || code,
      name: text(raw.name), address: text(raw.address), taxDepartment: text(raw.taxDepartment), status: text(raw.status),
      updatedAt: text(raw.updatedAt) || undefined, legalRep: text(raw.legalRep) || undefined,
    };
    const warning = data.status && !/^(?:(?:nnt|người nộp thuế)\s+)?đang hoạt động(?:\s|$)/i.test(data.status)
      ? `Cảnh báo: Trạng thái NNT trên Tổng cục Thuế là "${data.status}". Cần kiểm tra rủi ro pháp lý/nợ đọng thuế!`
      : undefined;
    return { success: true, data, warning };
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { success: false, error: "Không tìm thấy Người nộp thuế trên Cổng Tổng cục Thuế (hoặc Cổng TCT phản hồi chậm quá 15s). Vui lòng kiểm tra lại MST hoặc nhập tay thông tin." };
    }
    return { success: false, error: "Lỗi kết nối tới dịch vụ tra cứu mã số thuế" };
  }
}
