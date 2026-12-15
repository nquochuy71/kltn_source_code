import { buildContractDocxData, type ContractDocxInput } from "@/lib/contract/docx";
import type { TemplateDef } from "./catalog";

// Dữ liệu mẫu giả định để render thử file Word tải lên trước khi nhận.
// Giúp phát hiện các lỗi cú pháp lồng thẻ, hỏng bảng biểu trước khi lưu vào hệ thống.

export const SAMPLE_CONTRACT: ContractDocxInput = {
  templateKind: "company",
  contractNumber: "01/2026/HĐDV-DHP",
  signedAt: new Date("2026-01-15T00:00:00.000Z"),
  serviceStartAt: new Date("2026-02-01T00:00:00.000Z"),
  serviceEndAt: new Date("2026-12-01T00:00:00.000Z"),
  employeeRange: "từ 10 đến 20 người",
  hrServiceNames: ["Đăng ký BHXH", "Quyết toán thuế TNCN"],
  partyA: {
    name: "CÔNG TY TNHH MẪU THỬ DHP",
    address: "123 Đường Mẫu, Phường Bến Nghé, Quận 1, TP.HCM",
    taxCode: "0300000000",
    phone: "0900000000",
    repGender: "Ông",
    repName: "NGUYỄN VĂN MẪU",
    repTitle: "Giám đốc",
  },
  partyB: {
    name: "CÔNG TY TNHH DỊCH VỤ KẾ TOÁN DHP VIỆT NAM",
    taxCode: "0314379237",
    address: "TP. Hồ Chí Minh",
    branch: "",
    phone: "0900000001",
    email: "info@ketoandhp.vn",
    rep: "Ông TRẦN MINH ĐẠT",
    repTitle: "Giám Đốc",
  },
  vatPercent: 8,
  netFee: 10_000_000n,
  vatFee: 800_000n,
  grossFee: 10_800_000n,
  amountInWords: "Mười triệu tám trăm nghìn đồng",
  items: [
    {
      name: "Dịch vụ kế toán trọn gói",
      unit: "Tháng",
      period: "4",
      unitPrice: 2_000_000n,
      amount: 8_000_000n,
      oldUnitPrice: 1_800_000n,
      oldVatPercent: 8,
      newVatPercent: 8,
    },
    {
      name: "Dịch vụ báo cáo thuế",
      unit: "Tháng",
      period: "4",
      unitPrice: 500_000n,
      amount: 2_000_000n,
      oldUnitPrice: 400_000n,
      oldVatPercent: 8,
      newVatPercent: 8,
    },
  ],
  refContractNo: "05/2025/HĐDV-DHP",
  refContractDate: new Date("2025-06-01T00:00:00.000Z"),
  addendumContent: "Hai bên thống nhất điều chỉnh phí dịch vụ kể từ tháng 02/2026 theo thỏa thuận mới.",
};

export function sampleDataFor(def: TemplateDef): Record<string, unknown> {
  if (def.owner === "quote") {
    return {
      ...Object.fromEntries(def.vars.filter((variable) => !variable.loop).map(({ name, label }) => [name, label])),
      quote_no: "BG-081126",
      quote_date: "08/11/2026",
      client_name: "Công ty minh họa",
      bank_account_number: "1234567890",
      qr_sentinel: "@@DHP_QR_IMAGE@@",
      items: [
        { stt: 1, index: 1, name: "Kế toán theo quý", unit: "Quý", quantity: 1, price: "7.000.000", amount: "7.000.000", note: "Ghi chú minh họa" },
        { stt: 2, index: 2, name: "Quyết toán năm", unit: "Năm", quantity: 1, price: "12.000.000", amount: "12.000.000", note: "" },
      ],
      total_amount: "19.000.000",
    };
  }
  const kind = def.key as ContractDocxInput["templateKind"];
  return buildContractDocxData({ ...SAMPLE_CONTRACT, templateKind: kind });
}
