import "server-only";
import { type Role, LeadStatus, CustomerType, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { getCustomerScopeWhere } from "@/lib/rbac";
import { normalizeTaxCode, taxCodeVariants, VIETNAM_TAX_CODE_REGEX } from "@/lib/tax-validator";
import { requireLeadAccess, requireLeadAssignment } from "./access";
import { NotificationService } from "@/modules/notifications/service";
import { ValidationError } from "@/lib/errors";
import { assertQuoteServiceConflicts, QuoteServiceWarning } from "./lib/quote-service-conflicts";
import { getQuoteTaxPeriod } from "./lib/quote-tax-period-db";
import { fetchTaxPayer, type TaxPayerDetails } from "@/lib/tax-payer-lookup";

type LeadActor = { id: string; role: Role };
export function openLeadTaxWhere(digits: string, excludeId?: string): Prisma.LeadWhereInput {
  return { id: excludeId ? { not: excludeId } : undefined, deletedAt: null, status: { notIn: ["WON", "LOST"] }, OR: [
    { taxCode: { in: taxCodeVariants(digits) } }, { identityCard: digits },
  ] };
}

export const leadSchema = z.object({
  title: z.string().min(2, "Tiêu đề cơ hội tối thiểu 2 ký tự"),
  customerType: z.nativeEnum(CustomerType).default(CustomerType.DOANH_NGHIEP),
  companyName: z.string().optional().nullable(),
  taxCode: z.string().optional().nullable().refine((val) => {
    if (!val || val.trim() === "") return true;
    return VIETNAM_TAX_CODE_REGEX.test(val.trim());
  }, "Mã số thuế / số định danh phải gồm 10, 12 hoặc 13 chữ số.").transform((value) => value ? normalizeTaxCode(value) : value),
  identityCard: z.string().optional().nullable().refine((val) => {
    if (!val || val.trim() === "") return true;
    const clean = val.replace(/[^0-9]/g, "");
    return clean.length === 12;
  }, "Số CCCD phải gồm 12 chữ số"),
  legalRepName: z.string().trim().max(255).optional().nullable(),
  legalRepTitle: z.string().trim().max(150).optional().nullable(),
  contactName: z.string().optional().nullable(),
  contactPhone: z.string().optional().nullable().refine((val) => {
    if (!val || val.trim() === "") return true;
    const clean = val.replace(/[^0-9+() -]/g, "");
    return clean.length >= 8 && clean.length <= 15;
  }, "Số điện thoại không hợp lệ"),
  contactEmail: z.string().optional().nullable().refine((val) => {
    if (!val || val.trim() === "") return true;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
  }, "Email không hợp lệ"),
  value: z.coerce.number().min(0, "Giá trị cơ hội không hợp lệ"),
  source: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
  assigneeId: z.string().optional().nullable(),
  linkedCustomerId: z.string().nullable().optional(),
  address: z.string().optional().nullable(),
  businessField: z.string().optional().nullable(),
  establishedAt: z.string().optional().nullable().transform((val) => (val ? new Date(val) : null)),
  taxAgent: z.string().optional().nullable(),
  vatMethod: z.string().optional().nullable(),
  taxPeriod: z.string().optional().nullable(),
  firstTaxPeriod: z.string().optional().nullable(),
  accountingSoft: z.string().optional().nullable(),
  invoiceSoft: z.string().optional().nullable(),
  estimatedDocuments: z.coerce.number().optional().nullable(),
  employeeCount: z.coerce.number().optional().nullable(),
  hasPayrollBhxh: z.preprocess((val) => val === "true" || val === true, z.boolean().default(false)),
  priorAccountingStatus: z.string().optional().nullable(),
  priorTaxObligation: z.string().optional().nullable(),
  vatPercent: z.coerce.number().min(0, "VAT tối thiểu 0%").max(100, "VAT tối đa 100%").optional().nullable(),
  discountPercent: z.coerce.number().min(0, "Chiết khấu tối thiểu 0%").max(100, "Chiết khấu tối đa 100%").optional().nullable(),
}).superRefine((data, ctx) => {
  if (
    data.hasPayrollBhxh &&
    (data.employeeCount === null || data.employeeCount === undefined || data.employeeCount < 1)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Doanh nghiệp có phát sinh lao động đóng BHXH bắt buộc phải nhập số lượng lao động từ 1 trở lên",
      path: ["employeeCount"],
    });
  }
});

function formNumberOrNull(formData: FormData, field: string): number | null {
  const value = formData.get(field);
  return value === null || value === "" ? null : Number(value);
}

export async function createLead(actor: LeadActor, formData: FormData, mobile = false) {
  await requireLeadAccess(actor.id, actor.role, "sales.create");


  const requestedAssignee = (formData.get("assigneeId") as string) || actor.id;
  await requireLeadAssignment(actor.id, actor.role, requestedAssignee, actor.id);
  const rawTax = (formData.get("taxCode") as string)?.trim() || "";
  const rawIdentity = (formData.get("identityCard") as string)?.trim() || "";
  let finalTax: string | null = rawTax || null;
  let finalIdentity: string | null = rawIdentity || null;

  // Nếu người dùng nhập CCCD 12 chữ số vào ô MST (theo TT 90/2026/TT-BTC dùng CCCD làm MST cho HKD/cá nhân)
  if (finalTax && !finalIdentity) {
    const cleanNum = finalTax;
    if (cleanNum.length === 12) {
      finalIdentity = cleanNum;
      finalTax = cleanNum; // Giữ lại cả finalTax và finalIdentity
    }
  }

  const raw = {
    title: formData.get("title") as string,
    customerType: (formData.get("customerType") as CustomerType) || CustomerType.DOANH_NGHIEP,
    companyName: formData.get("companyName") as string,
    taxCode: finalTax,
    identityCard: finalIdentity,
    legalRepName: formData.get("legalRepName"),
    legalRepTitle: formData.get("legalRepTitle"),
    contactName: formData.get("contactName") as string,
    contactPhone: formData.get("contactPhone") as string,
    contactEmail: formData.get("contactEmail") as string,
    value: formData.get("value") ? Number(formData.get("value")) : 0,
    source: formData.get("source") as string,
    note: formData.get("note") as string,
    assigneeId: (formData.get("assigneeId") as string) || actor.id,
    linkedCustomerId: (formData.get("linkedCustomerId") as string) || null,
    address: formData.get("address") as string,
    businessField: formData.get("businessField") as string,
    establishedAt: (formData.get("establishedAt") as string) || null,
    taxAgent: formData.get("taxAgent") as string,
    vatMethod: formData.get("vatMethod") as string,
    taxPeriod: formData.get("taxPeriod") as string,
    firstTaxPeriod: formData.get("firstTaxPeriod") as string,
    accountingSoft: formData.get("accountingSoft") as string,
    invoiceSoft: formData.get("invoiceSoft") as string,
    estimatedDocuments: formNumberOrNull(formData, "estimatedDocuments"),
    employeeCount: formData.get("employeeCount") ? Number(formData.get("employeeCount")) : null,
    hasPayrollBhxh: formData.get("hasPayrollBhxh") === "true",
    priorAccountingStatus: formData.get("priorAccountingStatus") as string,
    priorTaxObligation: formData.get("priorTaxObligation") as string,
    vatPercent: formData.get("vatPercent") !== null && formData.get("vatPercent") !== "" ? Number(formData.get("vatPercent")) : 10,
    discountPercent: formData.get("discountPercent") !== null && formData.get("discountPercent") !== "" ? Number(formData.get("discountPercent")) : 0,
  };

  const parsed = leadSchema.safeParse(raw);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
  }

  try {
    const checkTaxCode = parsed.data.taxCode?.trim();
    const checkIdentity = parsed.data.identityCard?.trim();
    const linkedCustId = parsed.data.linkedCustomerId?.trim() || null;

    if (mobile && linkedCustId && (!(checkTaxCode || checkIdentity) || !await prisma.customer.findFirst({
      where: { AND: [await getCustomerScopeWhere({ userId: actor.id, role: actor.role }), {
        id: linkedCustId, deletedAt: null, OR: [
          ...(checkTaxCode ? [{ taxCode: { in: taxCodeVariants(checkTaxCode) } }] : []),
          ...(checkIdentity ? [{ identityCard: checkIdentity }] : []),
        ],
      }] }, select: { id: true },
    }))) throw new ValidationError("Hồ sơ khách hàng không khớp hoặc nằm ngoài phạm vi được xem.");

    if (checkTaxCode && checkTaxCode !== "") {
      const dupCust = await prisma.customer.findFirst({
        where: { taxCode: { in: taxCodeVariants(checkTaxCode) }, deletedAt: null },
      });
      // Nếu đã liên kết với khách cũ mà MST trùng với chính khách đó -> HỢP LỆ. Chỉ báo lỗi khi MST thuộc về KHÁCH HÀNG KHÁC
      if (dupCust && dupCust.id !== linkedCustId) {
        if (mobile) throw new ValidationError("MST/CCCD đã có hồ sơ khách hàng. Cần liên kết hồ sơ trong phạm vi được xem.");
        return {
          success: false,
          error: linkedCustId
            ? `Mã số thuế [${checkTaxCode}] thuộc về khách hàng khác (${dupCust.name} - ${dupCust.fileCode || ""}), không khớp với khách hàng đang liên kết`
            : `Mã số thuế [${checkTaxCode}] đã thuộc về hồ sơ khách hàng: ${dupCust.name} (${dupCust.fileCode || ""}). Vui lòng chọn 'Liên kết Khách hàng sẵn có'.`
        };
      }
    }

    if (checkIdentity && checkIdentity !== "") {
      const dupCust = await prisma.customer.findFirst({
        where: { identityCard: checkIdentity, deletedAt: null },
      });
      if (dupCust && dupCust.id !== linkedCustId) {
        if (mobile) throw new ValidationError("MST/CCCD đã có hồ sơ khách hàng. Cần liên kết hồ sơ trong phạm vi được xem.");
        return {
          success: false,
          error: linkedCustId
            ? `Số CCCD [${checkIdentity}] thuộc về khách hàng khác (${dupCust.name} - ${dupCust.fileCode || ""}), không khớp với khách hàng đang liên kết`
            : `Số CCCD [${checkIdentity}] đã thuộc về hồ sơ khách hàng: ${dupCust.name} (${dupCust.fileCode || ""}). Vui lòng chọn 'Liên kết Khách hàng sẵn có'.`
        };
      }
    }

    const customFieldsRaw = formData.get("customFields") as string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let customFieldsJson: Record<string, any> | undefined = undefined;
    if (customFieldsRaw) {
      try {
        customFieldsJson = JSON.parse(customFieldsRaw);
      } catch {}
    }

    // Parse quoteItems from form
    const quoteItemsRaw = formData.get("quoteItems") as string;
    type QuoteItem = { applicablePeriod?: string; serviceCatalogId?: string; serviceName: string; billingType: string; quantity: number; unitPrice: number; amount: number; note?: string; };
    let quoteItems: QuoteItem[] = [];
    if (quoteItemsRaw) {
      try { quoteItems = JSON.parse(quoteItemsRaw); } catch {}
    }

    // Compute value from quoteItems grand total if provided, otherwise use form value
    const quoteGrandTotalRaw = formData.get("quoteGrandTotal") as string;
    const computedValue = quoteItems.length > 0 && quoteGrandTotalRaw
      ? Math.round(Number(quoteGrandTotalRaw))
      : parsed.data.value;

    const inferredTaxPeriod = await getQuoteTaxPeriod(prisma, quoteItems);
    const actorId = actor.id;
    const lead = await prisma.$transaction(async (tx) => {
      const digits = (checkTaxCode || checkIdentity || "").replace(/\D/g, "");
      if (digits) {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"lead-tax:" + digits}))::text`;
        if (mobile && await tx.lead.findFirst({ where: openLeadTaxWhere(digits), select: { id: true } })) {
          throw new ValidationError("Mã số thuế/CCCD đã có cơ hội bán hàng đang mở.");
        }
      }
      await assertQuoteServiceConflicts(tx, linkedCustId, quoteItems, undefined, String(formData.get("confirmedServiceWarning") ?? ""));
      const saved = await tx.lead.create({
        data: {
          title: parsed.data.title,
          customerType: parsed.data.customerType,
          companyName: parsed.data.companyName || null,
          taxCode: parsed.data.taxCode || null,
          identityCard: parsed.data.identityCard || null,
          legalRepName: parsed.data.legalRepName || null,
          legalRepTitle: parsed.data.legalRepTitle || null,
          contactName: parsed.data.contactName || null,
          contactPhone: parsed.data.contactPhone || null,
          contactEmail: parsed.data.contactEmail || null,
          value: BigInt(computedValue),
          source: parsed.data.source || "Truyền thống",
          note: parsed.data.note || null,
          assigneeId: parsed.data.assigneeId || actor.id,
          linkedCustomerId: parsed.data.linkedCustomerId || null,
          status: LeadStatus.NEW,

          address: parsed.data.address || null,
          businessField: parsed.data.businessField || null,
          establishedAt: parsed.data.establishedAt,
          taxAgent: parsed.data.taxAgent || null,
          vatMethod: parsed.data.vatMethod || null,
          taxPeriod: inferredTaxPeriod || parsed.data.taxPeriod || null,
          firstTaxPeriod: inferredTaxPeriod === "KHONG_AP_DUNG" ? null : parsed.data.firstTaxPeriod || null,
          accountingSoft: parsed.data.accountingSoft || null,
          invoiceSoft: parsed.data.invoiceSoft || null,
          estimatedDocuments: parsed.data.estimatedDocuments ?? null,
          employeeCount: parsed.data.employeeCount || null,
          hasPayrollBhxh: parsed.data.hasPayrollBhxh,
          priorAccountingStatus: parsed.data.priorAccountingStatus || "Chưa rõ tình trạng",
          priorTaxObligation: parsed.data.priorTaxObligation || null,
          vatPercent: parsed.data.vatPercent !== undefined && parsed.data.vatPercent !== null ? parsed.data.vatPercent : 10,
          discountPercent: parsed.data.discountPercent !== undefined && parsed.data.discountPercent !== null ? parsed.data.discountPercent : 0,

          customFields: {
            annualRevenueRange: "CHUA_RO",
            hasImportExport: "CHUA_RO",
            hasBranchesOrPos: "CHUA_RO",
            payrollBhxhStatus: "CHUA_RO",
            ...(customFieldsJson || {}),
          },
          items: quoteItems.length > 0 ? {
            create: quoteItems.map((it) => ({
              applicablePeriod: it.applicablePeriod?.trim() || null,
              serviceCatalogId: it.serviceCatalogId || null,
              serviceName: it.serviceName,
              quantity: it.quantity,
              unitPrice: BigInt(it.unitPrice),
              amount: BigInt(it.amount),
              billingType: it.billingType || (it.serviceName?.toLowerCase().includes("quý") ? "DINH_KY_QUY" : "ONEOFF"),
              note: it.note ? `[${it.billingType}] ${it.note}` : `[${it.billingType}]`,
            })),
          } : undefined,
        },
      });
      await audit({
        action: "sales.lead.create", userId: actorId, entityType: "Lead", entityId: saved.id,
        detail: { meta: { status: saved.status, assigneeId: saved.assigneeId, source: ["Website Lead", "Giới thiệu (Referral)", "Sự kiện Doanh nghiệp", "Cold Call", "Truyền thống"]
          .includes(saved.source ?? "") ? saved.source : null } },
      }, tx);
      return saved;
    });

    await NotificationService.emit({ type: "CRM_LEAD_ASSIGNED", recipientIds: [lead.assigneeId], excludeActorId: actor.id, title: "Bạn được giao cơ hội bán hàng", body: lead.title, link: "/sales", entityType: "Lead", entityId: lead.id });
    return { success: true, message: "Tạo cơ hội bán hàng thành công!", leadId: lead.id };
  } catch (error) {
    if (error instanceof QuoteServiceWarning) return { success: false, error: error.message, serviceWarning: error.message };
    if (error instanceof ValidationError) return { success: false, error: error.message };
    console.error("Error creating lead:", error);
    return { success: false, error: "Lỗi hệ thống khi tạo cơ hội bán hàng" };
  }
}

export interface TaxLookupResult extends TaxPayerDetails {
  existingCustomer?: { id: string; name: string; fileCode: string | null } | null;
  existingLead?: { id: string; title: string } | null;
}

export async function lookupTaxPayer(actor: LeadActor, taxCode: string, includeLocalMatches = true): Promise<{
  success: boolean;
  data?: TaxLookupResult;
  error?: string;
  warning?: string;
}> {
  await requireLeadAccess(actor.id, actor.role, "sales.view");


  const code = taxCode.trim();
  if (!VIETNAM_TAX_CODE_REGEX.test(code)) {
    return { success: false, error: "Mã số thuế hoặc số định danh sai định dạng." };
  }
  const clean = code.replace("-", "");

  try {
    // 1. Kiểm tra đối chiếu trong hệ thống nội bộ trước (Local First)
    const [existingCustomer, existingLead] = includeLocalMatches ? await Promise.all([
      prisma.customer.findFirst({
        where: {
          OR: [{ taxCode: { in: taxCodeVariants(clean) } }, { customerType: "HO_KINH_DOANH", identityCard: clean }],
          deletedAt: null,
        },
        select: { id: true, name: true, fileCode: true },
      }),
      prisma.lead.findFirst({
        where: {
          taxCode: { in: taxCodeVariants(clean) },
          deletedAt: null,
          status: { notIn: [LeadStatus.WON, LeadStatus.LOST] },
        },
        select: { id: true, title: true },
      }),
    ]) : [null, null];

    const lookup = await fetchTaxPayer(code);
    if (!lookup.success) return {
      success: false, error: lookup.error,
      data: lookup.notFound && (existingCustomer || existingLead) ? {
        taxID: clean, name: existingCustomer?.name || "", address: "", taxDepartment: "", status: "Không có trên TCT",
        existingCustomer, existingLead,
      } : undefined,
    };
    return {
      success: true, data: { ...lookup.data, existingCustomer, existingLead }, warning: lookup.warning,
    };
  } catch (error: unknown) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { success: false, error: "Không tìm thấy Người nộp thuế trên Cổng Tổng cục Thuế (hoặc Cổng TCT phản hồi chậm quá 15s). Vui lòng kiểm tra lại MST hoặc nhập tay thông tin." };
    }
    console.error("Lỗi khi tra cứu MST:", error);
    return { success: false, error: "Lỗi kết nối tới dịch vụ tra cứu mã số thuế" };
  }
}
