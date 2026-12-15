import { z } from "zod";
import { calculateQuoteTotals } from "@/lib/sales/quote-totals";
import { inferTaxPeriodFromQuoteItems } from "./quote-tax-period";

type Section = "essential" | "tax" | "quote";
export type QuoteReadinessIssue = { section: Section; message: string };
type StageData = {
  title?: string | null; companyName?: string | null; contactName?: string | null;
  contactPhone?: string | null; contactEmail?: string | null; businessField?: string | null;
  taxPeriod?: string | null; firstTaxPeriod?: string | null; estimatedDocuments?: number | null;
  items?: ReadonlyArray<{ status?: string | null }>; value?: number | bigint | null;
};

export function getQualificationIssue(lead: StageData): QuoteReadinessIssue | null {
  if (!lead.companyName?.trim() && !lead.contactName?.trim()) return { section: "essential",
    message: "Chuyển sang Tư vấn & khảo sát yêu cầu tên khách hàng hoặc tên công ty" };
  if (!lead.contactPhone?.trim() && !lead.contactEmail?.trim()) return { section: "essential",
    message: "Chuyển sang Tư vấn & khảo sát yêu cầu ít nhất một kênh liên hệ (Số điện thoại hoặc Email)" };
  if (!lead.title?.trim()) return { section: "essential",
    message: "Chuyển sang Tư vấn & khảo sát yêu cầu thông tin nhu cầu dịch vụ sơ bộ (Tiêu đề cơ hội)" };
  return null;
}

// Shared by the pipeline validator and the quote button, using the effective service tax period.
export function getQuotedStageIssue(lead: StageData, taxPeriod = lead.taxPeriod): QuoteReadinessIssue | null {
  const qualifying = getQualificationIssue(lead);
  if (qualifying) return qualifying;
  if (!lead.businessField?.trim()) return { section: "tax",
    message: "Chuyển sang Báo giá yêu cầu điền thông tin lĩnh vực kinh doanh trong phần khảo sát" };
  if (!taxPeriod?.trim()) return { section: "tax",
    message: "Chuyển sang Báo giá yêu cầu điền thông tin kỳ kê khai thuế trong phần khảo sát" };
  if (taxPeriod !== "KHONG_AP_DUNG") {
    if (!lead.firstTaxPeriod?.trim()) return { section: "tax",
      message: "Chuyển sang Báo giá yêu cầu chọn kỳ bắt đầu phục vụ trong phần khảo sát" };
    if (lead.estimatedDocuments == null) return { section: "tax",
      message: "Vui lòng nhập số chứng từ ước tính/tháng trong tab Chuyên môn Kế toán - Thuế rồi lưu." };
    if (!Number.isFinite(lead.estimatedDocuments) || lead.estimatedDocuments < 0) return { section: "tax",
      message: "Số chứng từ ước tính/tháng không được nhỏ hơn 0" };
  }
  if (!lead.items?.some((item) => item.status !== "REMOVED")) return { section: "quote",
    message: "Chuyển sang Báo giá yêu cầu lập báo giá ít nhất 1 dịch vụ hợp lệ" };
  if (!Number.isFinite(Number(lead.value)) || Number(lead.value) <= 0) return { section: "quote",
    message: "Giá trị báo giá phải lớn hơn 0" };
  return null;
}

type QuoteItem = Parameters<typeof inferTaxPeriodFromQuoteItems>[0][number] & { quantity: number; unitPrice: number };

export function getQuoteSendIssue({ lead, items, catalog, vatPercent, discountPercent, unsavedSection }: {
  lead: StageData; items: QuoteItem[]; catalog?: Parameters<typeof inferTaxPeriodFromQuoteItems>[1];
  vatPercent: number; discountPercent: number; unsavedSection?: "essential" | "tax" | null;
}): QuoteReadinessIssue | null {
  if (unsavedSection) return { section: unsavedSection,
    message: "Hãy lưu thông tin cơ hội và chuyên môn đã chỉnh sửa trước khi gửi báo giá." };
  if (!z.email().safeParse(lead.contactEmail?.trim()).success) return { section: "essential",
    message: "Hãy điền email khách hàng hợp lệ trong tab Thông tin cơ hội rồi lưu." };
  const active = items.filter((item) => item.status !== "REMOVED");
  if (!active.length || active.length > 100 || active.some((item) => !item.serviceName.trim()
    || item.serviceName.trim().length > 240 || !Number.isSafeInteger(item.quantity) || item.quantity <= 0
    || !Number.isInteger(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > 999_999_999_999)) {
    return { section: "quote", message: "Hãy hoàn thiện dịch vụ, số lượng và đơn giá hợp lệ trước khi gửi báo giá." };
  }
  if (![vatPercent, discountPercent].every((rate) => Number.isFinite(rate) && rate >= 0 && rate <= 100)) {
    return { section: "quote", message: "VAT và chiết khấu phải từ 0 đến 100%." };
  }
  const { grandTotal } = calculateQuoteTotals(active.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0), discountPercent, vatPercent);
  return getQuotedStageIssue({ ...lead, items: active, value: grandTotal }, inferTaxPeriodFromQuoteItems(active, catalog) ?? lead.taxPeriod);
}
