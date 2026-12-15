import "server-only";

import fs from "node:fs";
import path from "node:path";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { groupDot } from "@/lib/money-words";

const TEMPLATE_FILE: Record<string, string> = {
  company: "contract.docx",
  oneoff: "contract_oneoff.docx",
  hkd: "contract.docx", // Legacy records resolve to the canonical template.
  addendum: "contract_addendum.docx",
  addendum_hr: "contract_addendum.docx",
};

const withVat = (p: bigint, vat: number) => (p * BigInt(100 + Math.max(0, Math.round(vat)))) / 100n;

export type ContractPartyA = {
  name: string;
  address: string;
  taxCode: string | null;
  phone: string;
  repGender: string;
  repName: string;
  repTitle: string;
};

export type ContractDocxItem = {
  name: string;
  applicablePeriod?: string | null;
  unit: string;
  period: string;
  unitPrice: bigint;
  amount: bigint;
  oldUnitPrice?: bigint | null;
  oldVatPercent?: number | null;
  newVatPercent?: number | null;
};

export type ContractDocxInput = {
  templateKind: "company" | "oneoff" | "hkd" | "addendum" | "addendum_hr";
  accumulateToParent?: boolean;
  effectiveAt?: Date | null;
  expireAt?: Date | null;
  paymentTerms?: string | null;
  contractNumber: string;
  signedAt: Date | null;
  serviceStartAt: Date | null;
  serviceEndAt?: Date | null;
  employeeRange?: string | null;
  hrServiceNames?: string[];
  partyA: ContractPartyA;
  partyB: {
    name: string;
    taxCode: string;
    address?: string | null;
    branch?: string | null;
    phone?: string | null;
    email?: string | null;
    rep?: string | null;
    repTitle?: string | null;
  };
  vatPercent: number;
  discountPercent?: number;
  netFee: bigint;
  vatFee: bigint;
  grossFee: bigint;
  amountInWords: string;
  items: ContractDocxItem[];
  refContractNo?: string | null;
  refContractDate?: Date | null;
  addendumContent?: string | null;
};

const pad2 = (n: number) => String(n).padStart(2, "0");
const dmy = (d: Date | null | undefined) =>
  d ? { day: pad2(d.getUTCDate()), month: pad2(d.getUTCMonth() + 1), year: String(d.getUTCFullYear()) } : { day: "", month: "", year: "" };

const adjDirection = (oldIncl: bigint, newIncl: bigint): string =>
  newIncl > oldIncl ? "tăng" : newIncl < oldIncl ? "giảm" : "thay đổi";

export function buildContractDocxData(input: ContractDocxInput): Record<string, unknown> {
  const sign = dmy(input.signedAt);
  const start = dmy(input.serviceStartAt);
  const finish = dmy(input.serviceEndAt);
  const ref = dmy(input.refContractDate);
  const isPriceAddendum = input.templateKind === "addendum" && !input.accumulateToParent;
  
  const finishMY = finish.month && finish.year ? `${finish.month}/${finish.year}` : "";
  const adjPeriodType = input.serviceEndAt ? "cho đến hết tháng" : "cho đến khi có phụ lục điều chỉnh mới";
  
  const services = input.items.map((it, i) => {
    const oldIncl = withVat(it.oldUnitPrice ?? it.unitPrice, it.oldVatPercent ?? input.vatPercent);
    const newIncl = withVat(it.unitPrice, it.newVatPercent ?? input.vatPercent);
    return {
      item_index: String(i + 1),
      item_name: it.name.trim() + (input.templateKind === "oneoff" && it.applicablePeriod ? ` – niên độ ${it.applicablePeriod}` : ""),
      applicable_period: it.applicablePeriod ?? "",
      name_lines: it.name.split("\n").map((t) => ({ text: t })),
      item_unit: it.unit || "Tháng",
      item_period: it.period || "",
      item_price: groupDot(isPriceAddendum ? oldIncl : it.unitPrice),
      item_unit_price: groupDot(it.unitPrice),
      item_amount: groupDot(it.amount),
      total_before_vat: groupDot(isPriceAddendum ? newIncl : it.amount),
      adj_direction: it.oldUnitPrice == null ? "dịch vụ mới" : oldIncl === newIncl ? "giữ nguyên" : adjDirection(oldIncl, newIncl),
      adj_period_type: adjPeriodType,
      service_finish_month_year: finishMY,
    };
  });
  
  const grandTotal = input.grossFee;
    
  const first = input.items[0];
  const rootItem = {
    item_index: first ? "1" : "",
    item_name: first ? first.name.trim() : "",
    item_unit: first ? first.unit || "Tháng" : "",
    item_period: first ? first.period || "" : "",
    item_price: first ? groupDot(isPriceAddendum ? withVat(first.oldUnitPrice ?? first.unitPrice, first.oldVatPercent ?? 0) : first.unitPrice) : "",
    item_amount: first ? groupDot(first.amount) : "",
  };
  const rootTotalBeforeVat = groupDot(input.netFee);
  const subtotal = input.items.reduce((sum, item) => sum + item.amount, 0n);
  const discountAmount = subtotal - input.netFee;
  const paymentTerms = [input.paymentTerms ?? "Theo thỏa thuận thanh toán của hai bên.",
    (input.discountPercent ?? 0) > 0
      ? `Chiết khấu thương mại ${input.discountPercent}%: ${groupDot(discountAmount)} đồng, áp dụng trước VAT.` : "",
  ].filter(Boolean).join("\n");
  
  return {
    contract_number: input.contractNumber,
    contract_day: sign.day,
    contract_month: sign.month,
    contract_year: sign.year,
    signed_day: sign.day,
    signed_month: sign.month,
    signed_year: sign.year,
    effective_date: input.effectiveAt ? input.effectiveAt.toLocaleDateString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" }) : "theo ngày ký",
    expire_date: (input.expireAt ?? input.serviceEndAt)?.toLocaleDateString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" }) ?? "theo thỏa thuận của hai bên",
    service_deadline: input.serviceEndAt?.toLocaleDateString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" }) ?? "",
    applicable_period: [...new Set(input.items.flatMap((it) => it.applicablePeriod ? [it.applicablePeriod] : []))].join(", "),
    is_dinh_ky: input.templateKind === "company" || input.templateKind === "hkd",
    is_vu_viec: input.templateKind === "oneoff",
    payment_terms: paymentTerms,
    subtotal_before_discount: groupDot(subtotal),
    discount_percent: input.discountPercent ?? 0,
    discount_amount: groupDot(discountAmount),
    addendum_purpose: input.accumulateToParent ? "Bổ sung dịch vụ, cộng thêm vào phí cơ bản của hợp đồng gốc" : "Thay thế toàn bộ bảng phí cơ bản; các dịch vụ bổ sung còn hiệu lực được tính riêng",
    party_a_name: input.partyA.name.toUpperCase(),
    party_a_address: input.partyA.address,
    party_a_tax_code: input.partyA.taxCode,
    party_a_phone: input.partyA.phone,
    party_a_rep_gender: input.partyA.repGender,
    party_a_rep_name: input.partyA.repName.toUpperCase(),
    party_a_rep: input.partyA.repName.toUpperCase(),
    party_a_rep_title: input.partyA.repTitle,
    party_b_name: input.partyB.name,
    party_b_tax_code: input.partyB.taxCode,
    party_b_address: input.partyB.address ?? "",
    party_b_branch: input.partyB.branch ?? "",
    party_b_phone: input.partyB.phone ?? "",
    party_b_email: input.partyB.email ?? "",
    party_b_rep: input.partyB.rep ?? "Đại diện công ty",
    party_b_rep_title: input.partyB.repTitle ?? "Giám Đốc",
    service_start_month: start.month,
    service_start_year: start.year,
    service_start_month_year: start.month && start.year ? `${start.month}/${start.year}` : "",
    service_finish_month_year: finishMY,
    adj_direction: first ? adjDirection(withVat(first.oldUnitPrice ?? first.unitPrice, first.oldVatPercent ?? 0), withVat(first.unitPrice, first.newVatPercent ?? 0)) : "thay đổi",
    adj_period_type: adjPeriodType,
    ...rootItem,
    total_before_vat: rootTotalBeforeVat,
    vat_rate: `${pad2(input.vatPercent)}%`,
    old_vat_rate: pad2(first?.oldVatPercent ?? input.vatPercent),
    new_vat_rate: pad2(first?.newVatPercent ?? input.vatPercent),
    vat_amount: groupDot(input.vatFee),
    grand_total: groupDot(grandTotal),
    amount_in_words: input.amountInWords,
    services,
    employee_range: input.employeeRange ?? "",
    hr_services: (input.hrServiceNames ?? []).map((n) => ({ service_name: n })),
    ref_contract_number: input.refContractNo ?? "",
    ref_contract_no: input.refContractNo ?? "",
    ref_contract_date: input.refContractDate ? `${ref.day}/${ref.month}/${ref.year}` : "",
    modified_content: input.addendumContent ?? "",
    addendum_content: input.addendumContent ?? "",
  };
}

export function renderContractDocxFrom(templateBuffer: Buffer, input: ContractDocxInput): Buffer {
  const zip = new PizZip(templateBuffer);
  const doc = new Docxtemplater(zip, {
    delimiters: { start: "{{", end: "}}" },
    paragraphLoop: true,
    linebreaks: true,
  });
  doc.render(buildContractDocxData(input));
  return doc.getZip().generate({ type: "nodebuffer" });
}

export function renderContractDocx(input: ContractDocxInput): Buffer {
  const file = TEMPLATE_FILE[input.templateKind];
  if (!file) throw new Error(`Loại template không hợp lệ: ${input.templateKind}`);
  const templatePath = path.join(process.cwd(), "public", "templates", file);
  return renderContractDocxFrom(fs.readFileSync(templatePath), input);
}

