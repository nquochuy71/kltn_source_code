import { contractDate, documentEnd, type EffectiveDocument } from "./lifecycle";
import { contractDateErrors } from "./date-validation";

type ActivationDocument = Pick<EffectiveDocument, "docType" | "effectiveAt" | "expireAt" | "serviceStartAt" | "serviceEndAt" | "terminationDate"> & {
  contractType: string;
  addendumContent: string | null;
};

// The toolbar and activation service must agree on the saved document's basic requirements.
export function contractActivationBlockReason(contract: ActivationDocument, now = new Date()): string | null {
  const end = documentEnd(contract);
  if (end && contractDate(end) < contractDate(now)) {
    return "Hợp đồng/phụ lục đã hết thời hạn cung ứng, không thể kích hoạt dịch vụ.";
  }
  if (contract.docType === "HOP_DONG") {
    if (!contract.effectiveAt || !contract.expireAt || !contract.serviceEndAt || (contract.contractType === "DINH_KY" && !contract.serviceStartAt)) {
      return "Điền đủ ngày hiệu lực, ngày hết hiệu lực và các mốc cung ứng trước khi kích hoạt.";
    }
    const dateError = Object.values(contractDateErrors(contract))[0];
    if (dateError) return dateError;
  } else if (!contract.addendumContent?.trim()) {
    return "Nhập nội dung và căn cứ điều chỉnh của phụ lục.";
  }
  return null;
}
