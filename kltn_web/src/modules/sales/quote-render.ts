import "server-only";
import type { Role } from "@prisma/client";
import { auditBestEffort } from "@/lib/audit";
import { requireLeadAccess } from "./access";
import { prisma } from "@/lib/db";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { resolveTemplateBuffer, staticTemplateBuffer } from "@/lib/doc-template/store";
import { templateByKey } from "@/lib/doc-template/catalog";
import QRCode from "qrcode";
import { z } from "zod";
import { defaultTransferContent, generateVietQrEmvPayload, normalizeTransferContent } from "@/lib/finance/vietqr";
import { setQuoteQrImage } from "@/lib/sales/quote-docx";
import { calculateQuoteTotals } from "@/lib/sales/quote-totals";
import { readVietnameseMoney } from "@/lib/money-words";
import { currentQuoteDate, currentQuoteNumber, defaultQuoteTitle, paymentPresets } from "./quote-export-options";
import { isQuoteLocked } from "./lib/quote-policy";

export const transferSchema = z.object({
  bankId: z.string().cuid().optional(),
  bankVersion: z.iso.datetime().optional(),
  amount: z.number().int().positive().max(999_999_999_999).optional(),
  content: z.string().trim().max(100),
});

const exportSchema = z.object({
  title: z.string().trim().min(1).max(240),
  date: z.iso.date(),
  terms: z.string().max(4000),
  transfer: transferSchema,
  draft: z.object({
    vatPercent: z.number().min(0).max(100),
    discountPercent: z.number().min(0).max(100),
    items: z.array(z.object({
      serviceName: z.string().trim().min(1).max(240),
      quantity: z.number().positive(),
      unitPrice: z.number().int().nonnegative().max(999_999_999_999),
      billingType: z.string().max(40).nullable().optional(),
      note: z.string().max(4000).nullable().optional(),
    })).min(1).max(100),
  }),
});

export const qrOptions = { width: 480, margin: 4, errorCorrectionLevel: "M" } as const;

export type QuoteDocxResult =
  | { success: true; filename: string; base64: string; error?: never; validationErrors?: never }
  | { success: false; error: string; validationErrors?: string[]; filename?: never; base64?: never };

export async function exportQuoteDocx(actor: { id: string; role: Role }, leadId: string, input?: unknown, requireSavedQuote = false): Promise<QuoteDocxResult> {
  await requireLeadAccess(actor.id, actor.role, "sales.quote", leadId);
  const parsed = input === undefined ? undefined : exportSchema.safeParse(input);
  if (parsed && !parsed.success) {
    const messages: Record<string, string> = {
      title: "Nhập tiêu đề báo giá từ 1 đến 240 ký tự.",
      date: "Chọn ngày lập báo giá hợp lệ.",
      terms: "Nội dung thanh toán tối đa 4.000 ký tự.",
      bankId: "Chọn lại tài khoản nhận tiền.",
      bankVersion: "Tải lại danh sách tài khoản nhận tiền.",
      amount: "Số tiền VietQR phải là số nguyên dương tối đa 12 chữ số hoặc để trống.",
      content: "Nội dung chuyển khoản tối đa 100 ký tự.",
      vatPercent: "VAT phải từ 0 đến 100%.",
      discountPercent: "Chiết khấu phải từ 0 đến 100%.",
      items: "Báo giá cần từ 1 đến 100 dòng dịch vụ.",
      serviceName: "Tên dịch vụ phải từ 1 đến 240 ký tự.",
      quantity: "Số lượng phải lớn hơn 0.",
      unitPrice: "Đơn giá phải là số nguyên từ 0 đến 999.999.999.999 đồng.",
      billingType: "Hình thức tính phí không hợp lệ. Chọn lại dịch vụ.",
      note: "Ghi chú tối đa 4.000 ký tự.",
    };
    const validationErrors = [...new Set(parsed.error.issues.map(({ path }) => {
      const message = messages[String(path.at(-1))] ?? "Dữ liệu báo giá không đầy đủ. Hãy mở lại màn hình xuất báo giá.";
      return typeof path[2] === "number" && path[1] === "items" ? `Dòng dịch vụ ${path[2] + 1}: ${message}` : message;
    }))];
    return { success: false, error: validationErrors[0], validationErrors };
  }
  const options = parsed?.data;

  try {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: {
        items: true,
        assignee: { select: { name: true, email: true, employeeProfile: { select: { phone: true } } } },
        linkedCustomer: { select: { fileCode: true } },
      },
    });

    if (!lead) {
      return { success: false, error: "Không tìm thấy cơ hội bán hàng" };
    }
    if (requireSavedQuote && !lead.items.some(item => item.status !== "REMOVED")) {
      return { success: false, error: "Chưa có báo giá. Hãy lập báo giá trên Web trước khi chia sẻ." };
    }

    const [issuer, bank] = await Promise.all([
      prisma.companyProfile.findFirst(),
      options
        ? (options.transfer.bankId ? prisma.bankAccount.findFirst({ where: { id: options.transfer.bankId, active: true } }) : null)
        : prisma.bankAccount.findFirst({ where: { active: true, isDefault: true } }),
    ]);
    if (options?.transfer.bankId && (!bank || bank.updatedAt.toISOString() !== options.transfer.bankVersion)) {
      return { success: false, error: "Tài khoản đã thay đổi. Hãy mở lại hộp thoại để chọn tài khoản đang hoạt động." };
    }
    const formattedDate = (options?.date ?? currentQuoteDate()).split("-").reverse().join("/");
    const format = new Intl.NumberFormat("vi-VN");
    const locked = isQuoteLocked(lead.status);
    const draft = locked || requireSavedQuote ? undefined : options?.draft;
    const activeItems = draft?.items.map((item) => ({ ...item, amount: item.quantity * item.unitPrice }))
      ?? lead.items.filter((item) => item.status !== "REMOVED");
    const itemsFormatted = activeItems.map((it, idx) => {
      return {
        stt: idx + 1, index: idx + 1,
        name: it.serviceName,
        unit: it.billingType === "DINH_KY_THANG" ? "Tháng"
          : it.billingType === "DINH_KY_QUY" ? "Quý"
          : it.billingType === "DINH_KY_NAM" ? "Năm" : "Lần",
        quantity: it.quantity,
        price: format.format(Number(it.unitPrice)),
        amount: format.format(Number(it.amount)),
        note: it.note || "",
      };
    });

    const subtotal = activeItems.reduce((sum, it) => sum + Number(it.amount), 0);
    const discountPercent = draft?.discountPercent ?? Number(lead.discountPercent ?? 0);
    const vatPercent = draft?.vatPercent ?? Number(lead.vatPercent ?? 10);
    const { afterDiscount, vatAmount, grandTotal } = calculateQuoteTotals(subtotal, discountPercent, vatPercent);

    const transferContent = bank ? normalizeTransferContent(options?.transfer.content ?? defaultTransferContent) : "";
    const png = bank ? await QRCode.toBuffer(generateVietQrEmvPayload({
      ...bank, amount: options?.transfer.amount, content: transferContent,
    }), qrOptions).catch(() => undefined) : undefined;
    const [quoteDay, quoteMonth, quoteYear] = formattedDate.split("/");
    const data = {
      quote_title: options?.title ?? defaultQuoteTitle,
      quote_no: currentQuoteNumber(lead.linkedCustomer?.fileCode),
      quote_date: formattedDate,
      quote_day: quoteDay, quote_month: quoteMonth, quote_year: quoteYear,
      sales_rep_name: lead.assignee?.name ?? "",
      sales_rep_email: lead.assignee?.email ?? "",
      sales_rep_phone: lead.assignee?.employeeProfile?.phone ?? "",
      client_tax_code: lead.taxCode || lead.identityCard || "",
      client_address: lead.address ?? "",
      contact_name: lead.contactName ?? "", contact_phone: lead.contactPhone ?? "", contact_email: lead.contactEmail ?? "",
      company_name: issuer?.name ?? "", company_tax_code: issuer?.taxCode ?? "", company_address: issuer?.address ?? "",
      company_phone: issuer?.phone ?? "", company_email: issuer?.email ?? "",
      vat_rate: `${vatPercent}%`,
      qr_sentinel: "@@DHP_QR_IMAGE@@",
      issuer_name: issuer?.name || "",
      issuer_details: "",
      issuer_signer: [issuer?.legalRepTitle, issuer?.legalRep].filter(Boolean).join(" · "),
      client_name: lead.companyName || "Quý khách hàng",
      contact_info: [lead.contactName, lead.contactPhone, lead.contactEmail].filter(Boolean).join(" · "),
      items: itemsFormatted,
      subtotal_amount: format.format(afterDiscount),
      discount_label: discountPercent ? `(${discountPercent}%)` : "",
      vat_percent: vatPercent,
      vat_amount: format.format(vatAmount),
      total_amount: format.format(grandTotal),
      total_amount_in_words: readVietnameseMoney(grandTotal),
      payment_terms_desc: locked || requireSavedQuote ? (lead.paymentTerms ?? "") : (options?.terms ?? (lead.paymentTerms || paymentPresets[0][1])),
      bank_account_holder: bank?.accountHolder ?? "",
      bank_account_number: bank?.accountNumber ?? "",
      bank_name: bank?.bankName ?? "",
      bank_branch: bank?.bankBranch ?? "",
      transfer_content: transferContent,
      transfer_instructions: png
        ? options?.transfer.amount ? `Số tiền trong mã QR: ${format.format(options.transfer.amount)} VNĐ.` : "Quý khách nhập số tiền khi quét mã VietQR."
        : "",
    };
    const render = (buffer: Buffer) => {
      const doc = new Docxtemplater(new PizZip(buffer), {
        paragraphLoop: true, linebreaks: true, delimiters: { start: "{{", end: "}}" },
      });
      doc.render(data);
      const rendered = doc.getZip();
      const qrEmbedded = setQuoteQrImage(rendered, png);
      return { base64: rendered.generate({ type: "nodebuffer" }).toString("base64"), qrEmbedded };
    };
    let output: ReturnType<typeof render>;
    try {
      output = render(await resolveTemplateBuffer("quote"));
    } catch (error) {
      console.warn("Using default quote template after render failure", error instanceof Error ? error.message : "");
      output = render(staticTemplateBuffer(templateByKey("quote")!));
    }

    await auditBestEffort({
      action: "sales.quote.export_docx", userId: actor.id, entityType: "Lead", entityId: leadId,
      detail: { meta: { quoteNumber: data.quote_no, grandTotal: String(grandTotal), qrEmbedded: output.qrEmbedded } },
    });
    return {
      success: true,
      filename: `Bao_gia_${lead.companyName ? lead.companyName.replace(/[^a-zA-Z0-9]/g, "_") : "Lead"}_${Date.now()}.docx`,
      base64: output.base64,
    };
  } catch (error) {
    console.error("Error generating quote docx:", error);
    return { success: false, error: "Không thể tạo file báo giá .docx" };
  }
}
