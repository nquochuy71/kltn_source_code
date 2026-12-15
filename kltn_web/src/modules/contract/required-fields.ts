import type { ContractDateField } from "./date-validation";

export type RequiredContractField = ContractDateField | "customerId" | "customerRep" | "signedAt" | "parentContractId" | "addendumContent" | "items";
type DateValue = Date | string | null | undefined;

type RequiredContractFields = Record<ContractDateField | "signedAt", DateValue> & {
  customerId: string;
  customerRep: string | null;
  docType: string;
  contractType: string;
  parentContractId: string | null;
  addendumContent: string | null;
  items: readonly { name: string }[];
};

export function contractRequiredErrors(contract: RequiredContractFields): Partial<Record<RequiredContractField, string>> {
  const errors: Partial<Record<RequiredContractField, string>> = {};
  const isMain = contract.docType === "HOP_DONG";
  if (!contract.customerId.trim()) errors.customerId = "Chọn khách hàng.";
  if (isMain && !contract.customerRep?.trim()) errors.customerRep = "Nhập tên người đại diện hoặc chủ hộ kinh doanh.";
  if (!contract.signedAt) errors.signedAt = "Nhập ngày ký.";
  if (!contract.effectiveAt) errors.effectiveAt = "Nhập ngày hiệu lực.";

  if (isMain) {
    if (!contract.expireAt) errors.expireAt = "Nhập ngày hết hiệu lực hợp đồng.";
    if (contract.contractType === "DINH_KY" && !contract.serviceStartAt) errors.serviceStartAt = "Chọn kỳ bắt đầu phục vụ.";
    if (!contract.serviceEndAt) errors.serviceEndAt = "Nhập hạn hoàn thành dịch vụ.";
    if (!contract.items.length) errors.items = "Thêm ít nhất một dòng dịch vụ.";
  } else {
    if (!contract.parentContractId?.trim()) errors.parentContractId = "Chọn hợp đồng gốc đang hiệu lực.";
    if (!contract.addendumContent?.trim()) errors.addendumContent = "Nhập nội dung điều chỉnh của phụ lục.";
  }
  const emptyRow = contract.items.findIndex((item) => !item.name.trim());
  if (emptyRow >= 0) errors.items = `Nhập tên dịch vụ ở dòng ${emptyRow + 1}.`;
  return errors;
}
