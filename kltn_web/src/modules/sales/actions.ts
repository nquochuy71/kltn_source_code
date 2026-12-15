"use server";

import { normalizeTaxCode, taxCodeVariants, VIETNAM_TAX_CODE_REGEX } from "@/lib/tax-validator";

import { getCustomerScopeWhere, requirePermission } from "@/lib/rbac";
import { assertCustomerInScope } from "@/modules/crm/service";
import { lockCustomerLifecycle } from "@/modules/crm/status-history";
import { leadScope, requireLeadAccess, requireLeadAssignment } from "./access";
import { createLead, leadSchema, lookupTaxPayer, openLeadTaxWhere } from "./lead-intake";
import { auth } from "@/lib/auth";
import { NotificationService } from "@/modules/notifications/service";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { revalidateSalesRecords } from "@/modules/sales/record-revalidation";
import { LeadStatus, Prisma, CustomerType, Lead, LeadItem, DocumentStatus, Role } from "@prisma/client";
import { z } from "zod";
import { nextFileCode } from "@/lib/customer-code";
import { audit } from "@/lib/audit";
import { formatAuditLogForDisplay } from "@/lib/audit-catalog";
import { isDeepStrictEqual } from "node:util";
import { sameLeadItems } from "./lib/lead-item-snapshot";
import { assertQuoteServiceConflicts, QuoteServiceWarning } from "./lib/quote-service-conflicts";
import { AppError, ConflictError, ValidationError } from "@/lib/errors";
import type { AssigneeUser } from "./lib/hierarchy-helper";
import { determineWorkFrequency } from "./lib/billing-cycle-helper";
import { buildConversionQuote, type ConversionQuote } from "./lib/conversion-quote";
import { createLeadContractDraft } from "./lead-contract";

import { getQuoteTaxPeriod } from "./lib/quote-tax-period-db";
import { getQualificationIssue, getQuotedStageIssue } from "./lib/quote-readiness";

function formNumberOrNull(formData: FormData, field: string): number | null {
  const value = formData.get(field);
  return value === null || value === "" ? null : Number(value);
}

async function retryConversionTransaction<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await run(); }
    catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034" || attempt >= 2) throw error;
    }
  }
}

export async function validateStatusTransition(
  leadId: string,
  targetStatus: LeadStatus,
  currentLead?: (Lead & { items: LeadItem[] }) | null
): Promise<{ success: boolean; error?: string }> {
  const session = await auth();
  if (!session?.user) return { success: false, error: "Chưa đăng nhập" };
  await requireLeadAccess(session.user.id, session.user.role, "sales.view", leadId);
  const lead = currentLead || await prisma.lead.findUnique({
    where: { id: leadId },
    include: { items: true },
  });
  if (!lead) return { success: false, error: "Không tìm thấy cơ hội bán hàng" };

  // 1. Chuyển sang QUALIFYING (Tư vấn & khảo sát)
  if (targetStatus === LeadStatus.QUALIFYING) {
    const issue = getQualificationIssue(lead);
    if (issue) return { success: false, error: issue.message };
  }

  // 2. Chuyển sang QUOTED (Báo giá)
  if (targetStatus === LeadStatus.QUOTED) {
    const taxPeriod = await getQuoteTaxPeriod(prisma, lead.items) ?? lead.taxPeriod;
    const issue = getQuotedStageIssue(lead, taxPeriod);
    if (issue) return { success: false, error: issue.message };
  }

  // 3. Chuyển sang WAITING_SIGN (Chờ phản hồi/ký)
  if (targetStatus === LeadStatus.WAITING_SIGN) {
    const quotedCheck = await validateStatusTransition(leadId, LeadStatus.QUOTED, lead);
    if (!quotedCheck.success) return quotedCheck;
  }

  // 4. Chuyển sang WON (Đã chốt)
  if (targetStatus === LeadStatus.WON) {
    const waitingCheck = await validateStatusTransition(leadId, LeadStatus.WAITING_SIGN, lead);
    if (!waitingCheck.success) return waitingCheck;

    if (lead.customerType === CustomerType.DOANH_NGHIEP && (!lead.taxCode || lead.taxCode.trim() === "")) {
      return { success: false, error: "Doanh nghiệp bắt buộc phải có Mã số thuế để chốt hợp đồng" };
    }
  }

  return { success: true };
}



export async function getSalesLeadsAction(filters?: {
  assigneeId?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
}) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập", data: [] };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.view");


  const whereClause: Prisma.LeadWhereInput = {
    deletedAt: null,
  };

  if (filters?.assigneeId) {
    if (filters.assigneeId === "UNASSIGNED") {
      whereClause.assigneeId = null;
    } else if (filters.assigneeId !== "ALL") {
      whereClause.assigneeId = filters.assigneeId;
    }
  }

  if (filters?.startDate || filters?.endDate) {
    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (filters.startDate) {
      createdAtFilter.gte = new Date(`${filters.startDate}T00:00:00+07:00`);
    }
    if (filters.endDate) {
      createdAtFilter.lte = new Date(`${filters.endDate}T23:59:59.999+07:00`);
    }
    whereClause.createdAt = createdAtFilter;
  }

  if (filters?.search) {
    whereClause.OR = [
      { title: { contains: filters.search, mode: "insensitive" } },
      { companyName: { contains: filters.search, mode: "insensitive" } },
      { contactName: { contains: filters.search, mode: "insensitive" } },
      { taxCode: { contains: filters.search, mode: "insensitive" } },
    ];
  }

  try {
    const leads = await prisma.lead.findMany({
      where: { AND: [whereClause, await leadScope(session.user.id, session.user.role)] },
      include: {
        assignee: { select: { id: true, name: true, email: true } },
        items: true,
        linkedCustomer: {
          select: {
            id: true,
            fileCode: true,
            name: true,
            serviceStatus: true,
            onboardingStatus: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const serializedLeads = leads.map((lead) => ({
      ...lead,
      value: Number(lead.value),
      items: lead.items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice),
        amount: Number(it.amount),
      })),
      linkedCustomer: lead.linkedCustomer || null,
    }));

    return { success: true, data: serializedLeads };
  } catch (error) {
    console.error("Error fetching leads:", error);
    return { success: false, error: "Không thể lấy danh sách cơ hội bán hàng", data: [] };
  }
}

export async function findMatchingCustomersAction(leadId: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.view", leadId);


  try {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
    });
    if (!lead) {
      return { success: false, error: "Không tìm thấy cơ hội bán hàng" };
    }

    const matches = await prisma.customer.findMany({
      where: {
        AND: [await getCustomerScopeWhere({ userId: session.user.id, role: session.user.role })],
        OR: [
          ...(lead.linkedCustomerId ? [{ id: lead.linkedCustomerId }] : []),
          lead.taxCode && lead.taxCode.trim() !== "" ? { taxCode: { in: taxCodeVariants(lead.taxCode.trim()) } } : undefined,
          lead.identityCard && lead.identityCard.trim() !== "" ? { identityCard: lead.identityCard.trim() } : undefined,
          lead.companyName && lead.companyName.trim() !== "" ? { name: { contains: lead.companyName.trim(), mode: "insensitive" } } : undefined,
        ].filter(Boolean) as Prisma.CustomerWhereInput[],
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        fileCode: true,
        taxCode: true,
        identityCard: true,
        legalRepName: true,
        legalRepTitle: true,
        managerId: true,
        assigneeId: true,
      },
      take: 5,
    });

    return { success: true, data: matches };
  } catch (error) {
    console.error("Error finding matching customers:", error);
    return { success: false, error: "Không thể tìm kiếm khách hàng trùng khớp" };
  }
}

export async function checkTaxCodeDuplicateAction(taxCode: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.view");

  try {
    const clean = taxCode.trim();
    if (!VIETNAM_TAX_CODE_REGEX.test(clean)) return { success: true, exists: false };
    const existing = await prisma.customer.findFirst({
      where: {
        OR: [
          { taxCode: { in: taxCodeVariants(clean) } },
          { customerType: "HO_KINH_DOANH", identityCard: clean }
        ],
        deletedAt: null
      },
      select: { id: true, name: true, fileCode: true }
    });
    return { success: true, exists: !!existing, customer: existing };
  } catch (error) {
    console.error("Error checking tax code duplicate:", error);
    return { success: false, error: "Lỗi hệ thống khi kiểm tra trùng mã số thuế/CCCD" };
  }
}

export type { TaxLookupResult } from "./lead-intake";

export async function lookupTaxPayerAction(taxCode: string) {
  const session = await auth();
  if (!session?.user) return { success: false, error: "Chưa đăng nhập" };
  return lookupTaxPayer(session.user, taxCode);
}


const conversionWizardSchema = z.object({
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  confirmedServiceWarning: z.string().max(12000).optional(),
  linkedCustomerId: z.string().min(1).max(191).nullish(),
  serviceStartAt: z.iso.date().nullish(),
  legalRepName: z.string().max(255).nullish(),
  legalRepTitle: z.string().max(150).nullish(),
  managerId: z.string().min(1).max(191).nullish(),
  assigneeId: z.string().min(1).max(191).nullish(),
  handoverNote: z.string().max(4000).nullish(),
}).strict();

const conversionQuoteChangedMessage = "Báo giá hoặc cơ hội vừa thay đổi. Hãy tải lại báo giá và kiểm tra trước khi xác nhận bàn giao.";

export async function getLeadConversionQuoteAction(leadId: string): Promise<
  { success: true; data: ConversionQuote } | { success: false; error: string }
> {
  const session = await auth();
  if (!session?.user) return { success: false, error: "Chưa đăng nhập" };
  if (!z.string().min(1).max(191).safeParse(leadId).success) {
    return { success: false, error: "Cơ hội bán hàng không hợp lệ." };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.convert", leadId);
  try {
    await requirePermission(session.user.id, session.user.role, "contracts.create");
    const lead = await prisma.lead.findUnique({
      where: { id: leadId, deletedAt: null },
      include: { items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
    });
    if (!lead) return { success: false, error: "Không tìm thấy cơ hội bán hàng." };
    return { success: true, data: buildConversionQuote(lead) };
  } catch (error) {
    if (error instanceof AppError) return { success: false, error: error.userMessage };
    return { success: false, error: "Không tải được báo giá mới nhất. Vui lòng thử lại." };
  }
}

export async function convertWonLeadToCustomerAndContractAction(
  leadId: string,
  customerType?: CustomerType,
  nameOverride?: string,
  taxCodeOverride?: string,
  wizardData?: z.infer<typeof conversionWizardSchema>
) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.convert", leadId);


  if (wizardData) {
    const parsed = conversionWizardSchema.safeParse(wizardData);
    if (!parsed.success) return { success: false, error: "Dữ liệu bàn giao không hợp lệ. Hãy mở lại bước bàn giao để tải báo giá mới nhất." };
    wizardData = parsed.data;
  }
  if (wizardData?.linkedCustomerId) await assertCustomerInScope({ userId: session.user.id, role: session.user.role, roles: [] }, wizardData.linkedCustomerId);
  try {
    await requirePermission(session.user.id, session.user.role, "contracts.create");
    const lead = await prisma.lead.findUnique({
      where: { id: leadId, deletedAt: null },
      include: { items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
    });

    if (!lead) {
      return { success: false, error: "Không tìm thấy cơ hội bán hàng" };
    }

    if (lead.linkedCustomerId) await assertCustomerInScope({ userId: session.user.id, role: session.user.role, roles: [] }, lead.linkedCustomerId);

    // A durable unique relation identifies retries; titles/notes are not identifiers.
    if (lead.status === LeadStatus.WON) {
      const existingContract = await prisma.contract.findUnique({ where: { sourceLeadId: leadId } });
      if (!existingContract || existingContract.deletedAt || existingContract.customerId !== lead.linkedCustomerId) {
        return { success: false, error: "Cơ hội đã chốt nhưng chưa có liên kết hợp đồng. Hãy kiểm tra hợp đồng của khách hàng trước khi xử lý tiếp để tránh tạo trùng." };
      }
      return {
        success: true,
        message: "Cơ hội này đã được chốt thành công trước đó.",
        customerId: existingContract.customerId,
        contractId: existingContract.id,
      };
    }

    const validation = await validateStatusTransition(leadId, LeadStatus.WON, lead);
    if (!validation.success) return { success: false, error: validation.error };

    const quote = buildConversionQuote(lead);
    if (quote.issue) return { success: false, error: quote.issue };
    if (wizardData?.quoteHash && wizardData.quoteHash !== quote.quoteHash) {
      return { success: false, error: conversionQuoteChangedMessage, code: "QUOTE_CHANGED" as const };
    }

    // 1. Determine CustomerType and name
    const customerTypeToUse: CustomerType = customerType || lead.customerType;
    let nameToUse = nameOverride?.trim() || lead.companyName || lead.title;

    if (!nameOverride?.trim() && (!lead.companyName || lead.companyName.trim() === "")) {
      nameToUse = lead.contactName || lead.title;
    }

    const finalTaxCode = taxCodeOverride !== undefined ? taxCodeOverride : lead.taxCode;

    // Validate tax code / identity card based on CustomerType (Thông tư 90/2026/TT-BTC)
    const rawTaxIdentifier = finalTaxCode?.trim() || "";
    if (rawTaxIdentifier && !VIETNAM_TAX_CODE_REGEX.test(rawTaxIdentifier)) {
      return { success: false, error: "Mã số thuế hoặc số định danh sai định dạng." };
    }
    const cleanTax = rawTaxIdentifier.replace("-", "");
    if (customerTypeToUse === CustomerType.DOANH_NGHIEP) {
      if (!cleanTax) {
        return { success: false, error: "Doanh nghiệp bắt buộc phải có Mã số thuế" };
      }
      if (cleanTax.length !== 10 && cleanTax.length !== 13) {
        return { success: false, error: "Mã số thuế doanh nghiệp phải gồm 10 hoặc 13 chữ số" };
      }
    } else if (customerTypeToUse === CustomerType.HO_KINH_DOANH) {
      if (cleanTax && cleanTax.length !== 10 && cleanTax.length !== 12 && cleanTax.length !== 13) {
        return { success: false, error: "Mã số thuế / CCCD hộ kinh doanh nếu có phải gồm 10, 12 hoặc 13 chữ số (Thông tư 90/2026)" };
      }
    }

    // 2. Check if Customer already exists using multiple levels of checks
    let customer = null;
    const targetCustId = wizardData?.linkedCustomerId || lead.linkedCustomerId;
    if (targetCustId) {
      customer = await prisma.customer.findFirst({
        where: { id: targetCustId, deletedAt: null },
      });
    }

    // Prevent duplicate: If creating a NEW customer via Wizard (no linkedCustomerId), but MST/CCCD already exists, return error
    if (wizardData && !targetCustId && cleanTax) {
      const dup = await prisma.customer.findFirst({
        where: {
          OR: [
            { taxCode: { in: taxCodeVariants(cleanTax) } },
            { identityCard: cleanTax }
          ],
          deletedAt: null
        },
        select: { id: true, name: true, fileCode: true }
      });
      if (dup) {
        return {
          success: false,
          error: `Mã số thuế / CCCD này đã thuộc về khách hàng: ${dup.name} (${dup.fileCode || "Chưa có mã"}). Vui lòng chọn 'Liên kết khách hàng' ở Bước 1.`
        };
      }
    }

    // Nếu không qua Wizard (convert tự động / programmatic) và chưa có targetCustId, chỉ match theo MST / CCCD
    if (!customer && !wizardData && cleanTax) {
      customer = await prisma.customer.findFirst({
        where: {
          OR: [
            { taxCode: { in: taxCodeVariants(cleanTax) } },
            { identityCard: cleanTax }
          ],
          deletedAt: null
        },
      });
    }

    if (customer) await assertCustomerInScope({ userId: session.user.id, role: session.user.role, roles: [] }, customer.id);

    if (wizardData) {
      if ((customer?.managerId && wizardData.managerId === null)
        || (customer?.assigneeId && wizardData.assigneeId === null)) {
        return { success: false, error: "Vui lòng chọn người thay thế cho vị trí quản lý hoặc kế toán phụ trách." };
      }
      const assignmentIds = [...new Set([
        wizardData.managerId,
        wizardData.assigneeId,
      ].filter((id): id is string => Boolean(id)))];
      const activeCount = assignmentIds.length ? await prisma.user.count({
        where: { id: { in: assignmentIds }, active: true, deletedAt: null },
      }) : 0;
      if (activeCount !== assignmentIds.length) {
        return { success: false, error: "Nhân sự được chọn không còn hoạt động. Vui lòng chọn người thay thế." };
      }
    }

    const representative = z.object({
      name: z.string().trim().min(1).max(255),
      title: z.string().trim().min(1).max(150),
    }).safeParse({
      name: wizardData ? wizardData.legalRepName : customer?.legalRepName || lead.legalRepName,
      title: wizardData ? wizardData.legalRepTitle : customer?.legalRepTitle || lead.legalRepTitle,
    });
    if (!representative.success) {
      return { success: false, error: "Vui lòng xác nhận họ tên và chức vụ người đại diện theo pháp luật trước khi chuyển đổi." };
    }

    const effectiveTaxPeriod = await getQuoteTaxPeriod(prisma, lead.items) ?? lead.taxPeriod;
    const oneOffOnly = effectiveTaxPeriod === "KHONG_AP_DUNG";
    const recurringTaxPeriod = effectiveTaxPeriod === "THANG" || effectiveTaxPeriod === "QUY" ? effectiveTaxPeriod : null;

    // 3. Create or update Customer in a transaction
    const txResult = await retryConversionTransaction(() => prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(813001)) AS lock`;
      const currentLead = await tx.lead.findUnique({
        where: { id: leadId, deletedAt: null }, include: { items: true },
      });
      if (currentLead?.status === LeadStatus.WON) {
        const existing = await tx.contract.findUnique({ where: { sourceLeadId: leadId } });
        if (existing && !existing.deletedAt && existing.customerId === currentLead.linkedCustomerId) {
          return { customerId: existing.customerId, contractId: existing.id, name: "", recipients: [] as (string | null)[], alreadyConverted: true };
        }
      }
      if (!currentLead || buildConversionQuote(currentLead).quoteHash !== quote.quoteHash) {
        throw new ConflictError(conversionQuoteChangedMessage);
      }
      const identifiers = [cleanTax, customerTypeToUse === "HO_KINH_DOANH" ? lead.identityCard : null]
        .filter((value): value is string => Boolean(value)).flatMap(taxCodeVariants);
      if (identifiers.length && await tx.customer.findFirst({
        where: {
          deletedAt: null, ...(customer ? { id: { not: customer.id } } : {}),
          OR: [
            { taxCode: { in: identifiers } },
            { customerType: "HO_KINH_DOANH", identityCard: { in: identifiers } },
          ],
        }, select: { id: true },
      })) {
        throw new Error("Mã số thuế hoặc số định danh đã thuộc hồ sơ khách hàng khác.");
      }
      let cust = customer;
      if (cust) await lockCustomerLifecycle(tx, cust.id);
      if (!cust) {
        const fileCode = await nextFileCode(tx);
        const effectiveServiceDate = wizardData?.serviceStartAt ? new Date(wizardData.serviceStartAt) : new Date();
        cust = await tx.customer.create({
          data: {
            customerType: customerTypeToUse,
            taxCode: cleanTax.length === 12 ? null : normalizeTaxCode(cleanTax) || null,
            identityCard: (cleanTax.length === 12 ? cleanTax : lead.identityCard) || null,
            name: nameToUse,
            legalRepName: representative.data.name,
            legalRepTitle: representative.data.title,
            fileCode,
            serviceStatus: "REVIEWING", // Đang tiếp nhận & hoàn thiện hồ sơ pháp lý
            pipelineStage: "ONBOARDING",
            assigneeId: wizardData ? (wizardData.assigneeId || null) : lead.assigneeId,
            managerId: wizardData ? (wizardData.managerId || null) : null,
            customFields: lead.customFields ?? undefined,
            serviceYear: new Date().getFullYear(),
            serviceStartAt: oneOffOnly ? null : effectiveServiceDate,
            serviceStartDate: oneOffOnly ? new Date() : effectiveServiceDate,
            address: lead.address,
            businessField: lead.businessField,
            establishedAt: lead.establishedAt,
            taxAgent: lead.taxAgent,
            vatMethod: lead.vatMethod,
            taxPeriod: recurringTaxPeriod,
            firstTaxPeriod: recurringTaxPeriod ? lead.firstTaxPeriod : null,
            accountingSoft: lead.accountingSoft,
            invoiceSoft: lead.invoiceSoft,
            estimatedDocuments: lead.estimatedDocuments,
            employeeCount: lead.employeeCount,
            hasPayrollBhxh: lead.hasPayrollBhxh,
            priorAccountingStatus: lead.priorAccountingStatus,
            priorTaxObligation: lead.priorTaxObligation,
            needsReview: true,
            reviewNote: wizardData?.handoverNote?.trim()
              ? `Ghi chú bàn giao từ Sales: ${wizardData.handoverNote.trim()}`
              : "Chuyển giao từ Sales: Cần kiểm tra GPKD để cập nhật Người ĐDPL, Vốn điều lệ và CCCD.",
            scaleNote: wizardData?.handoverNote?.trim()
              ? `📝 [Bàn giao từ Sales - ${new Date().toLocaleDateString("vi-VN")}]:\n${wizardData.handoverNote.trim()}`
              : null,
            onboardingStatus: "PENDING",
            onboardingDocuments: {
              create: customerTypeToUse === CustomerType.DOANH_NGHIEP ? [
                { name: "Giấy phép kinh doanh (GPKD)", required: true, status: "MISSING" },
                { name: "Điều lệ công ty", required: true, status: "MISSING" },
                { name: "CCCD/Hộ chiếu của người đại diện pháp luật", required: true, status: "MISSING" },
                { name: "Token / Chữ ký số điện tử", required: true, status: "MISSING" },
                { name: "Tài khoản trang Thuế điện tử (eTax)", required: true, status: "MISSING" },
              ] : [
                { name: "Giấy đăng ký hộ kinh doanh", required: true, status: "MISSING" },
                { name: "CCCD/Hộ chiếu của chủ hộ kinh doanh", required: true, status: "MISSING" },
                { name: "Token / Chữ ký số (nếu có)", required: false, status: "MISSING" },
              ],
            },
            onboardingHistories: {
              create: {
                fromStatus: "PENDING",
                toStatus: "PENDING",
                reason: "Khởi tạo hồ sơ onboarding tự động từ chốt cơ hội bán hàng",
                changedById: session.user.id,
              }
            }
          },
        });

      } else {
        cust = await tx.customer.update({
          where: { id: cust.id },
          data: {
            pipelineStage: cust.pipelineStage,
            serviceStartAt: oneOffOnly ? undefined : wizardData?.serviceStartAt ? new Date(wizardData.serviceStartAt) : (cust.serviceStartAt || new Date()),
            serviceStartDate: oneOffOnly ? undefined : wizardData?.serviceStartAt ? new Date(wizardData.serviceStartAt) : (cust.serviceStartDate || new Date()),
            legalRepName: representative.data.name,
            legalRepTitle: representative.data.title,
            onboardingStatus: cust.onboardingStatus === "ACTIVE" ? "ACTIVE" : "PENDING",
            assigneeId: wizardData?.assigneeId === undefined ? cust.assigneeId || lead.assigneeId : wizardData.assigneeId || null,
            managerId: wizardData?.managerId === undefined ? cust.managerId : wizardData.managerId || null,
            taxCode: cust.taxCode || (cleanTax.length === 12 ? null : normalizeTaxCode(cleanTax) || null),
            identityCard: cust.identityCard || (cleanTax.length === 12 ? cleanTax : lead.identityCard) || null,
            taxPeriod: recurringTaxPeriod ?? undefined,
            firstTaxPeriod: recurringTaxPeriod ? lead.firstTaxPeriod || cust.firstTaxPeriod : undefined,
            vatMethod: lead.vatMethod || cust.vatMethod || null,
            businessField: lead.businessField || cust.businessField || null,
            taxAgent: lead.taxAgent || cust.taxAgent || null,
            establishedAt: lead.establishedAt || cust.establishedAt || null,
            accountingSoft: lead.accountingSoft || cust.accountingSoft || null,
            invoiceSoft: lead.invoiceSoft || cust.invoiceSoft || null,
            estimatedDocuments: lead.estimatedDocuments ?? cust.estimatedDocuments ?? null,
            employeeCount: lead.employeeCount ?? cust.employeeCount ?? null,
            hasPayrollBhxh: lead.hasPayrollBhxh ?? cust.hasPayrollBhxh,
            priorAccountingStatus: lead.priorAccountingStatus || cust.priorAccountingStatus || null,
            priorTaxObligation: lead.priorTaxObligation || cust.priorTaxObligation || null,
            needsReview: true,
            reviewNote: wizardData?.handoverNote?.trim()
              ? `Ghi chú bàn giao từ Sales: ${wizardData.handoverNote.trim()}`
              : (cust.reviewNote || "Chuyển giao từ Sales: Cần kiểm tra GPKD để cập nhật Người ĐDPL, Vốn điều lệ và CCCD."),
            scaleNote: wizardData?.handoverNote?.trim()
              ? (cust.scaleNote ? `${cust.scaleNote}\n\n📝 [Bàn giao từ Sales - ${new Date().toLocaleDateString("vi-VN")}]:\n${wizardData.handoverNote.trim()}` : `📝 [Bàn giao từ Sales - ${new Date().toLocaleDateString("vi-VN")}]:\n${wizardData.handoverNote.trim()}`)
              : cust.scaleNote,
            customFields: (() => {
              const prev = (cust.customFields as Record<string, unknown>) || {};
              const leadCustom = (lead.customFields as Record<string, unknown>) || {};
              return { ...prev, ...leadCustom } as Prisma.InputJsonObject;
            })(),
          }
        });

        // Initialize onboarding documents for existing customer if none exist
        const docCount = await tx.customerOnboardingDocument.count({ where: { customerId: cust.id } });
        if (docCount === 0) {
          const docsToCreate = cust.customerType === CustomerType.DOANH_NGHIEP ? [
            { customerId: cust.id, name: "Giấy phép kinh doanh (GPKD)", required: true, status: DocumentStatus.MISSING },
            { customerId: cust.id, name: "Điều lệ công ty", required: true, status: DocumentStatus.MISSING },
            { customerId: cust.id, name: "CCCD/Hộ chiếu của người đại diện pháp luật", required: true, status: DocumentStatus.MISSING },
            { customerId: cust.id, name: "Token / Chữ ký số điện tử", required: true, status: DocumentStatus.MISSING },
            { customerId: cust.id, name: "Tài khoản trang Thuế điện tử (eTax)", required: true, status: DocumentStatus.MISSING },
          ] : [
            { customerId: cust.id, name: "Giấy đăng ký hộ kinh doanh", required: true, status: DocumentStatus.MISSING },
            { customerId: cust.id, name: "CCCD/Hộ chiếu của chủ hộ kinh doanh", required: true, status: DocumentStatus.MISSING },
            { customerId: cust.id, name: "Token / Chữ ký số (nếu có)", required: false, status: DocumentStatus.MISSING },
          ];
          await tx.customerOnboardingDocument.createMany({
            data: docsToCreate,
          });
        }
      }

      const contactName = lead.contactName?.trim() || null;
      const contactPhone = lead.contactPhone?.trim() || null;
      const contactEmail = lead.contactEmail?.trim() || null;
      if (contactName || contactPhone || contactEmail) {
        const contacts = await tx.contact.findMany({
          where: { customerId: cust.id, deletedAt: null },
          select: { name: true, phone: true, email: true, isPrimary: true },
        });
        const exists = contacts.some((contact) =>
          (contactPhone && contact.phone === contactPhone)
          || (contactEmail && contact.email?.toLowerCase() === contactEmail.toLowerCase())
          || (!contactPhone && !contactEmail && contact.name === contactName));
        if (!exists) {
          await tx.contact.create({
            data: {
              customerId: cust.id,
              name: contactName || "Người liên hệ",
              title: "Người liên hệ trao đổi",
              phone: contactPhone,
              email: contactEmail,
              isPrimary: !contacts.some((contact) => contact.isPrimary),
              note: "Đầu mối tiếp nhận từ cơ hội bán hàng (Sales)",
            },
          });
        }
      }

      // Commercial terms always come from the saved quote, never from the wizard payload.
      const itemsToUse = quote.items;

      // Check that all items have valid serviceCatalogId
      for (const it of itemsToUse) {
        if (!it.serviceCatalogId) {
          throw new ValidationError(`Dịch vụ "${it.name}" chưa chọn mã dịch vụ từ Danh mục (ServiceCatalog). Vui lòng chọn dịch vụ từ danh mục trước khi chốt.`);
        }
      }

      await assertQuoteServiceConflicts(tx, customer?.id ?? null, itemsToUse, leadId, wizardData?.confirmedServiceWarning);

      await lockCustomerLifecycle(tx, cust.id);
      const services = new Map<string, string>();
      // New services wait for a valid contract. Existing running services keep their current terms.
      for (const item of itemsToUse) {
        if (!item.serviceCatalogId) continue;
        const workFreq = determineWorkFrequency(item.billingCycle || "THANG", item.name);
        const existingService = await tx.customerService.findUnique({ where: { customerId_serviceCatalogId: {
          customerId: cust.id, serviceCatalogId: item.serviceCatalogId,
        } } });
        if (existingService?.active) {
          services.set(item.serviceCatalogId, existingService.id);
          continue;
        }
        const service = await tx.customerService.upsert({
          where: {
            customerId_serviceCatalogId: {
              customerId: cust.id,
              serviceCatalogId: item.serviceCatalogId,
            },
          },
          update: {
            billingCycle: item.billingCycle || "THANG",
            workFrequency: workFreq,
            managerId: wizardData?.managerId || null,
            assigneeId: wizardData?.assigneeId || lead.assigneeId || null,
            startDate: wizardData?.serviceStartAt ? new Date(wizardData.serviceStartAt) : null,
            negotiatedPrice: BigInt(item.unitPrice),
            statusReason: "Cập nhật từ chốt cơ hội bán hàng (chờ Hợp đồng bảo chứng)",
            statusEffectiveAt: wizardData?.serviceStartAt ? new Date(wizardData.serviceStartAt) : new Date(),
            statusUpdatedById: session.user.id,
          },
          create: {
            customerId: cust.id,
            serviceCatalogId: item.serviceCatalogId,
            billingCycle: item.billingCycle || "THANG",
            workFrequency: workFreq,
            active: false,
            status: "PENDING",
            managerId: wizardData ? (wizardData.managerId || null) : null,
            assigneeId: wizardData ? (wizardData.assigneeId || null) : (lead.assigneeId || null),
            startDate: wizardData?.serviceStartAt ? new Date(wizardData.serviceStartAt) : null,
            negotiatedPrice: BigInt(item.unitPrice),
            note: "Khởi tạo từ chốt cơ hội bán hàng (chờ Hợp đồng bảo chứng)",
            statusReason: "Khởi tạo từ chốt cơ hội bán hàng (chờ Hợp đồng bảo chứng)",
            statusEffectiveAt: wizardData?.serviceStartAt ? new Date(wizardData.serviceStartAt) : new Date(),
            statusUpdatedById: session.user.id,
          },
        });
        services.set(item.serviceCatalogId, service.id);
      }

      const contract = await createLeadContractDraft(tx, currentLead, cust, quote, session.user.id);
      await tx.customerServiceContractLink.createMany({ data: contract.items.map((item) => ({
        customerServiceId: services.get(item.serviceCatalogId!)!, contractId: contract.id,
        contractServiceItemId: item.id, status: "INACTIVE" as const, createdById: session.user.id,
        note: "Liên kết hợp đồng nháp từ chốt cơ hội; chưa kích hoạt dịch vụ.",
      })) });

      await tx.lead.update({
        where: { id: leadId, status: lead.status, updatedAt: lead.updatedAt },
        data: {
          status: LeadStatus.WON,
          linkedCustomerId: cust.id,
        },
      });

      const handoverText = wizardData?.handoverNote?.trim() ? ` - Ghi chú bàn giao: ${wizardData.handoverNote.trim()}` : "";
      await tx.auditLog.create({
        data: {
          userId: session.user.id,
          action: "lead.convert",
          entityType: "Lead",
          entityId: leadId,
          detail: `Chốt thành công cơ hội bán hàng. Đã tạo/liên kết Khách hàng [${cust.name}] (${cust.fileCode || cust.id}) và hợp đồng nháp ${contract.contractCode} (${contract.id})${handoverText}.`,
        }
      });

      return { customerId: cust.id, contractId: contract.id, name: cust.name, recipients: [cust.assigneeId, cust.managerId], alreadyConverted: false };
    }, { isolationLevel: "Serializable" }));

    revalidatePath("/sales");
    if (!txResult.alreadyConverted) {
      try {
        await NotificationService.emit({
          recipientIds: txResult.recipients, excludeActorId: session.user.id, type: "CRM_CUSTOMER_ASSIGNED",
          title: "Bạn được bàn giao khách hàng", body: txResult.name, link: `/customers/${txResult.customerId}`,
          dedupeKey: `lead:${leadId}:handover:${txResult.customerId}`,
        });
      } catch (notificationError) {
        console.error("Contract handover notification failed after commit:", notificationError);
      }
    }
    revalidatePath(`/customers/${txResult.customerId}`);
    await revalidateSalesRecords("/customers", "/contracts", `/sales/${leadId}`);

    return {
      success: true,
      message: "Đã chốt cơ hội và tạo hợp đồng nháp từ báo giá. Dịch vụ mới vẫn chờ kích hoạt.",
      customerId: txResult.customerId,
      contractId: txResult.contractId,
    };
  } catch (error) {
    if (error instanceof QuoteServiceWarning) return { success: false, error: error.userMessage, serviceWarning: error.userMessage };
    if (error instanceof ConflictError || (error instanceof Prisma.PrismaClientKnownRequestError
      && ["P2002", "P2034", "P2025"].includes(error.code))) {
      const committed = await prisma.lead.findUnique({ where: { id: leadId, deletedAt: null },
        select: { status: true, linkedCustomerId: true, convertedContract: { select: { id: true, customerId: true, deletedAt: true } } } });
      if (committed?.status === "WON" && committed.convertedContract && !committed.convertedContract.deletedAt
        && committed.convertedContract.customerId === committed.linkedCustomerId) {
        await assertCustomerInScope({ userId: session.user.id, role: session.user.role, roles: [] }, committed.linkedCustomerId!);
        return { success: true, message: "Cơ hội đã được chốt và tạo hợp đồng nháp.",
          customerId: committed.linkedCustomerId!, contractId: committed.convertedContract.id };
      }
      return { success: false, error: conversionQuoteChangedMessage, code: "QUOTE_CHANGED" as const };
    }
    if (error instanceof AppError) return { success: false, error: error.userMessage };
    console.error("Error converting won lead:", error);
    return { success: false, error: "Không thể tự động chuyển đổi Lead thành Hồ sơ Khách hàng" };
  }
}

export async function updateLeadStatusAction(
  leadId: string,
  newStatus: LeadStatus,
  lostReason?: string,
  customerType?: CustomerType,
  nameOverride?: string,
  taxCodeOverride?: string,
  transitionNote?: string
) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.edit", leadId);


  try {
    const currentLead = await prisma.lead.findUnique({
      where: { id: leadId },
      select: { id: true, status: true, title: true },
    });
    const oldStatus = currentLead?.status || "NEW";

    if (newStatus === LeadStatus.LOST) {
      if (!lostReason || lostReason.trim() === "") {
        return { success: false, error: "Trạng thái thất bại bắt buộc nhập lý do" };
      }
      const lead = await prisma.lead.update({
        where: { id: leadId },
        data: { status: newStatus, lostReason: lostReason.trim() },
      });

      await audit({
        userId: session.user.id,
        action: "lead.updateStatus",
        entityType: "Lead",
        entityId: leadId,
        detail: `Chuyển trạng thái từ [${oldStatus}] sang [THẤT BẠI]. Lý do: ${lostReason.trim()}`,
      });

      revalidatePath("/sales");
      return { success: true, data: { id: lead.id, status: lead.status } };
    }

    // Kiểm tra điều kiện chuyển tiếp trạng thái
    const validation = await validateStatusTransition(leadId, newStatus);
    if (!validation.success) {
      return { success: false, error: validation.error };
    }

    if (newStatus === LeadStatus.WON) {
      return await convertWonLeadToCustomerAndContractAction(
        leadId,
        customerType,
        nameOverride,
        taxCodeOverride,
        transitionNote ? { handoverNote: transitionNote } : undefined
      );
    }

    const lead = await prisma.lead.update({
      where: { id: leadId },
      data: { status: newStatus },
    });

    const noteSuffix = transitionNote?.trim() ? ` - Ghi chú: ${transitionNote.trim()}` : "";
    await audit({
      userId: session.user.id,
      action: "lead.updateStatus",
      entityType: "Lead",
      entityId: leadId,
      detail: `Chuyển trạng thái từ [${oldStatus}] sang [${newStatus}]${noteSuffix}`,
    });

    revalidatePath("/sales");
    return { success: true, data: { id: lead.id, status: lead.status } };
  } catch (error) {
    console.error("Error updating lead status:", error);
    return { success: false, error: "Không thể cập nhật trạng thái cơ hội bán hàng" };
  }
}

export async function createLeadAction(formData: FormData): Promise<{
  success: boolean;
  message?: string;
  leadId?: string;
  error?: string;
  serviceWarning?: string;
}> {
  const session = await auth();
  if (!session?.user) return { success: false, error: "Chưa đăng nhập" };
  const result = await createLead(session.user, formData);
  if (result.success) revalidatePath("/sales");
  return result;
}

export async function getSalesFilterAssigneesAction(): Promise<AssigneeUser[]> {
  const session = await auth();
  if (!session?.user) {
    return [];
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.view");


  try {
    const users = await prisma.user.findMany({
      where: {
        active: true,
        deletedAt: null,
        OR: [
          { role: { in: [Role.SALES, Role.MANAGER, Role.CEO] } },
          { assignedLeads: { some: { deletedAt: null } } },
        ],
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        departmentId: true,
        department: {
          select: { id: true, name: true, code: true },
        },
        supervisorId: true,
        supervisor: {
          select: { id: true, name: true, role: true },
        },
      },
      orderBy: { name: "asc" },
    });
    return users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      departmentId: u.departmentId,
      departmentName: u.department?.name || null,
      supervisorId: u.supervisorId,
      supervisorName: u.supervisor?.name || null,
      supervisorRole: u.supervisor?.role || null,
    }));
  } catch {
    return [];
  }
}

export async function getAssigneesListAction(): Promise<AssigneeUser[]> {
  const session = await auth();
  if (!session?.user) {
    return [];
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.view");


  try {
    const users = await prisma.user.findMany({
      where: { active: true },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        departmentId: true,
        department: {
          select: { id: true, name: true, code: true },
        },
        supervisorId: true,
        supervisor: {
          select: { id: true, name: true, role: true },
        },
      },
      orderBy: { name: "asc" },
    });
    return users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      departmentId: u.departmentId,
      departmentName: u.department?.name || null,
      supervisorId: u.supervisorId,
      supervisorName: u.supervisor?.name || null,
      supervisorRole: u.supervisor?.role || null,
    }));
  } catch {
    return [];
  }
}

export async function getCustomerServicesHistoryAction(customerId: string) {
  const parsed = z.string().min(1).max(128).safeParse(customerId);
  if (!parsed.success) return null;
  const session = await auth();
  if (!session?.user) return null;
  await requireLeadAccess(session.user.id, session.user.role, "sales.view");

  const customer = await prisma.customer.findFirst({
    where: {
      AND: [
        { id: parsed.data, deletedAt: null },
        await getCustomerScopeWhere({ userId: session.user.id, role: session.user.role }),
      ],
    },
    select: { name: true, fileCode: true },
  });
  if (!customer) return null;

  const services = await prisma.customerService.findMany({
    where: { customerId: parsed.data },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      billingCycle: true,
      statusEffectiveAt: true,
      negotiatedPrice: true,
      serviceCatalog: { select: { name: true, code: true } },
      contractLinks: {
        select: {
          id: true,
          contract: { select: { id: true, contractCode: true } },
          contractServiceItem: { select: { applicablePeriod: true } },
        },
      },
    },
  });

  return {
    ...customer,
    services: services.map((service) => ({
      ...service,
      negotiatedPrice: service.negotiatedPrice?.toString() ?? null,
    })),
  };
}

export async function checkTaxCodeLiveAction(value: string, leadId?: string) {
  const parsed = z.object({
    value: z.string().regex(/^(?:\d{10}|\d{12}|\d{13})$/),
    leadId: z.string().min(1).max(128).optional(),
  }).safeParse({ value, leadId });
  if (!parsed.success) return { customer: null, hasOpenLead: false };

  const session = await auth();
  if (!session?.user) return { customer: null, hasOpenLead: false };
  await requireLeadAccess(session.user.id, session.user.role, "sales.view");

  const [customer, match] = await Promise.all([
    findCustomerByTaxCodeAction(parsed.data.value),
    prisma.lead.findFirst({
      where: openLeadTaxWhere(parsed.data.value, parsed.data.leadId),
      select: { id: true },
    }),
  ]);
  return { customer, hasOpenLead: !!match };
}

export async function findCustomerByTaxCodeAction(taxCode: string) {
  const parsed = z.string().regex(/^(?:\d{10}|\d{12}|\d{13})$/).safeParse(taxCode);
  if (!parsed.success) return null;
  const result = await getCustomersDropdownAction(parsed.data);
  return result.success && result.data.length === 1 ? result.data[0] : null;
}

export async function getCustomersDropdownAction(taxCode?: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập", data: [] };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.view");


  try {
    const customers = await prisma.customer.findMany({
      where: {
        AND: [
          await getCustomerScopeWhere({ userId: session.user.id, role: session.user.role }),
          ...(taxCode ? [{
            OR: [
              { taxCode: { in: [taxCode, `${taxCode.slice(0, 10)}-${taxCode.slice(10)}`] } },
              { identityCard: taxCode },
            ],
          }] : []),
        ],
      },
      take: taxCode ? 2 : undefined,
      select: {
        id: true,
        fileCode: true,
        name: true,
        taxCode: true,
        identityCard: true,
        customerType: true,
        serviceStatus: true,
        onboardingStatus: true,
        address: true,
        businessField: true,
        vatMethod: true,
        taxPeriod: true,
        firstTaxPeriod: true,
        accountingSoft: true,
        invoiceSoft: true,
        estimatedDocuments: true,
        employeeCount: true,
        hasPayrollBhxh: true,
        priorAccountingStatus: true,
        priorTaxObligation: true,
        establishedAt: true,
        taxAgent: true,
        legalRepName: true,
        legalRepTitle: true,
        customFields: true,
        contacts: {
          where: { isPrimary: true, deletedAt: null },
          select: { name: true, phone: true, email: true },
        },
      },
      orderBy: [{ fileCode: "desc" }, { name: "asc" }],
    });

    const serialized = customers.map((c) => {
      const primaryContact = c.contacts[0] || null;
      return {
        id: c.id,
        fileCode: c.fileCode,
        name: c.name,
        taxCode: c.taxCode,
        identityCard: c.identityCard,
        customerType: c.customerType,
        serviceStatus: c.serviceStatus,
        onboardingStatus: c.onboardingStatus,
        address: c.address,
        businessField: c.businessField,
        vatMethod: c.vatMethod,
        taxPeriod: c.taxPeriod,
        firstTaxPeriod: c.firstTaxPeriod,
        accountingSoft: c.accountingSoft,
        invoiceSoft: c.invoiceSoft,
        estimatedDocuments: c.estimatedDocuments,
        employeeCount: c.employeeCount,
        hasPayrollBhxh: c.hasPayrollBhxh,
        priorAccountingStatus: c.priorAccountingStatus,
        priorTaxObligation: c.priorTaxObligation,
        establishedAt: c.establishedAt,
        taxAgent: c.taxAgent,
        legalRepName: c.legalRepName,
        legalRepTitle: c.legalRepTitle,
        annualRevenueRange: ((c.customFields as Record<string, unknown>)?.annualRevenueRange as string) || null,
        hasImportExport: (c.customFields as Record<string, unknown>)?.hasImportExport === true || (c.customFields as Record<string, unknown>)?.hasImportExport === "true",
        hasBranchesOrPos: (c.customFields as Record<string, unknown>)?.hasBranchesOrPos === true || (c.customFields as Record<string, unknown>)?.hasBranchesOrPos === "true",
        contactName: primaryContact?.name || null,
        contactPhone: primaryContact?.phone || null,
        contactEmail: primaryContact?.email || null,
      };
    });

    return { success: true, data: serialized };
  } catch (error) {
    console.error("Error fetching customers list for sales:", error);
    return { success: false, error: "Không thể lấy danh sách khách hàng", data: [] };
  }
}



export async function updateLeadAction(leadId: string, formData: FormData) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.edit", leadId);


  const existingLead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: { status: true, assigneeId: true },
  });
  if (!existingLead) return { success: false, error: "Không tìm thấy cơ hội bán hàng" };
  if (existingLead.status === LeadStatus.WON) {
    return {
      success: false,
      error: "Cơ hội này đã chốt thành công và chuyển thành Khách hàng. Vui lòng cập nhật thông tin tại Hồ sơ Khách hàng CRM.",
    };
  }

  await requireLeadAssignment(session.user.id, session.user.role, (formData.get("assigneeId") as string) || null, existingLead?.assigneeId ?? null);
  const rawTax = (formData.get("taxCode") as string)?.trim() || "";
  const rawIdentity = (formData.get("identityCard") as string)?.trim() || "";
  let finalTax: string | null = rawTax || null;
  let finalIdentity: string | null = rawIdentity || null;

  if (finalTax && !finalIdentity) {
    const cleanNum = finalTax;
    if (cleanNum.length === 12) {
      finalIdentity = cleanNum;
      finalTax = cleanNum; // Giữ lại cả finalTax và finalIdentity theo TT 90/2026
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
    assigneeId: (formData.get("assigneeId") as string) || null,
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
    vatPercent: formData.get("vatPercent") !== null && formData.get("vatPercent") !== "" ? Number(formData.get("vatPercent")) : undefined,
    discountPercent: formData.get("discountPercent") !== null && formData.get("discountPercent") !== "" ? Number(formData.get("discountPercent")) : undefined,
  };

  const parsed = leadSchema.safeParse(raw);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
  }

  try {
    const checkTaxCode = parsed.data.taxCode?.trim();
    const checkIdentity = parsed.data.identityCard?.trim();
    const linkedCustId = parsed.data.linkedCustomerId?.trim() || null;

    if (checkTaxCode && checkTaxCode !== "") {
      const dupCust = await prisma.customer.findFirst({
        where: { taxCode: { in: taxCodeVariants(checkTaxCode) }, deletedAt: null },
      });
      if (dupCust && dupCust.id !== linkedCustId) {
        return {
          success: false,
          error: linkedCustId
            ? `Mã số thuế [${checkTaxCode}] thuộc về khách hàng khác (${dupCust.name} - ${dupCust.fileCode || ""}), không khớp với khách hàng đang liên kết`
            : `Mã số thuế [${checkTaxCode}] đã thuộc về hồ sơ khách hàng: ${dupCust.name} (${dupCust.fileCode || ""}).`
        };
      }
    }

    if (checkIdentity && checkIdentity !== "") {
      const dupCust = await prisma.customer.findFirst({
        where: { identityCard: checkIdentity, deletedAt: null },
      });
      if (dupCust && dupCust.id !== linkedCustId) {
        return {
          success: false,
          error: linkedCustId
            ? `Số CCCD [${checkIdentity}] thuộc về khách hàng khác (${dupCust.name} - ${dupCust.fileCode || ""}), không khớp với khách hàng đang liên kết`
            : `Số CCCD [${checkIdentity}] đã thuộc về hồ sơ khách hàng: ${dupCust.name} (${dupCust.fileCode || ""}).`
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
    type QuoteItem = {
      applicablePeriod?: string;
      serviceCatalogId?: string;
      serviceName: string;
      billingType: string;
      quantity: number;
      unitPrice: number;
      amount: number;
      note?: string;
      status?: string;
      cancelReason?: string | null;
      cancelledAt?: string | null;
      cancelledById?: string | null;
    };
    let quoteItems: QuoteItem[] = [];
    if (quoteItemsRaw) {
      try { quoteItems = JSON.parse(quoteItemsRaw); } catch {}
    }
    const inferredTaxPeriod = await getQuoteTaxPeriod(prisma, quoteItems);

    // Compute value: prefer grand total from quote if active items present
    const quoteGrandTotalRaw = formData.get("quoteGrandTotal") as string;
    const activeItems = quoteItems.filter((it) => it.status !== "REMOVED");
    const computedValue = activeItems.length > 0 && quoteGrandTotalRaw
      ? Math.round(Number(quoteGrandTotalRaw))
      : (activeItems.length === 0 ? 0 : parsed.data.value);

    const hasQuoteItemsInForm = formData.has("quoteItems");
    if (
      ([LeadStatus.QUOTED, LeadStatus.WAITING_SIGN, LeadStatus.WON] as LeadStatus[]).includes(
        existingLead.status
      )
    ) {
      const activeCount = hasQuoteItemsInForm
        ? activeItems.length
        : await prisma.leadItem.count({ where: { leadId, status: "ACTIVE" } });
      if (activeCount === 0) {
        return {
          success: false,
          error: "Cơ hội ở trạng thái Báo giá / Chờ ký bắt buộc phải có ít nhất 1 dòng dịch vụ có hiệu lực.",
        };
      }
    }

    const actorId = session.user.id;
    const items = quoteItems.map((it) => ({
        leadId,
        applicablePeriod: it.applicablePeriod?.trim() || null,
        serviceCatalogId: it.serviceCatalogId || null,
        serviceName: it.serviceName,
        quantity: it.quantity,
        unitPrice: BigInt(it.unitPrice),
        amount: BigInt(it.amount),
        billingType: it.billingType || (it.serviceName?.toLowerCase().includes("quý") ? "DINH_KY_QUY" : "ONEOFF"),
        note: it.note ? `[${it.billingType}] ${it.note}` : `[${it.billingType}]`,
        status: it.status || "ACTIVE",
        cancelReason: it.cancelReason || null,
        cancelledAt: it.cancelledAt ? new Date(it.cancelledAt) : null,
        cancelledById: it.cancelledById || null,
      }));
    const data = {
      title: parsed.data.title,
      customerType: parsed.data.customerType,
      companyName: parsed.data.companyName || null,
      taxCode: parsed.data.taxCode || null,
      identityCard: parsed.data.identityCard || null,
      legalRepName: formData.has("legalRepName") ? parsed.data.legalRepName || null : undefined,
      legalRepTitle: formData.has("legalRepTitle") ? parsed.data.legalRepTitle || null : undefined,
      contactName: parsed.data.contactName || null,
      contactPhone: parsed.data.contactPhone || null,
      contactEmail: parsed.data.contactEmail || null,
      value: hasQuoteItemsInForm ? BigInt(computedValue) : undefined,
      source: parsed.data.source || "Truyền thống",
      note: parsed.data.note || null,
      assigneeId: parsed.data.assigneeId || null,
      linkedCustomerId: parsed.data.linkedCustomerId || null,
      customFields: customFieldsJson ?? undefined,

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
      vatPercent: parsed.data.vatPercent !== undefined && parsed.data.vatPercent !== null ? parsed.data.vatPercent : undefined,
      discountPercent: parsed.data.discountPercent !== undefined && parsed.data.discountPercent !== null ? parsed.data.discountPercent : undefined,
    };
    await prisma.$transaction(async (tx) => {
      const previous = await tx.lead.findUniqueOrThrow({
        where: { id: leadId, deletedAt: null }, include: { items: true },
      });
      if (previous.status === LeadStatus.WON) throw new Error("Cơ hội đã được chốt.");
      const fields = (Object.keys(data) as Array<keyof typeof data>).filter((key) =>
        data[key] !== undefined && !isDeepStrictEqual(previous[key], data[key]));
      const itemsChanged = items.length > 0 && !sameLeadItems(previous.items, items);
      if (!fields.length && !itemsChanged) return;
      if (itemsChanged || previous.linkedCustomerId !== linkedCustId) {
        await assertQuoteServiceConflicts(tx, linkedCustId, itemsChanged ? items : previous.items, leadId, String(formData.get("confirmedServiceWarning") ?? ""));
      }
      if (itemsChanged) {
        await tx.leadItem.deleteMany({ where: { leadId } });
        await tx.leadItem.createMany({ data: items });
      }
      const updated = await tx.lead.update({ where: { id: leadId }, data });
      await audit({
        action: "sales.lead.update", userId: actorId, entityType: "Lead", entityId: leadId,
        detail: { meta: {
          changedFields: [...fields, ...(itemsChanged ? ["items"] : [])],
          ...(fields.includes("vatPercent") && { previousVatPercent: previous.vatPercent, vatPercent: updated.vatPercent }),
          ...(fields.includes("discountPercent") && { previousDiscountPercent: previous.discountPercent, discountPercent: updated.discountPercent }),
          ...(fields.includes("assigneeId") && { previousAssigneeId: previous.assigneeId, assigneeId: updated.assigneeId }),
          ...(itemsChanged && { previousItemsCount: previous.items.length, itemsCount: items.length }),
        } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/sales");
    if (parsed.data.assigneeId && parsed.data.assigneeId !== existingLead.assigneeId) {
      await NotificationService.emit({ type: "CRM_LEAD_ASSIGNED", recipientIds: [parsed.data.assigneeId], excludeActorId: session.user.id, title: "Bạn được giao cơ hội bán hàng", body: parsed.data.title, link: "/sales", entityType: "Lead", entityId: leadId });
    }
    return { success: true, message: "Cập nhật cơ hội bán hàng thành công!" };
  } catch (error) {
    if (error instanceof QuoteServiceWarning) return { success: false, error: error.message, serviceWarning: error.message };
    if (error instanceof ValidationError) return { success: false, error: error.message };
    console.error("Error updating lead:", error);
    return { success: false, error: "Lỗi hệ thống khi cập nhật cơ hội bán hàng" };
  }
}

export async function deleteLeadAction(leadId: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.delete", leadId);


  try {
    const actorId = session.user.id;
    const failure = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.findUnique({ where: { id: leadId }, select: { status: true, deletedAt: true } });
      if (!lead) return "Không tìm thấy cơ hội bán hàng";
      if (lead.status === LeadStatus.WON) {
        return "Không thể xóa cơ hội bán hàng đã chốt thành công và phát sinh Khách hàng/Hợp đồng.";
      }
      if (lead.deletedAt) return null;
      await tx.lead.update({ where: { id: leadId }, data: { deletedAt: new Date() } });
      await audit({
        action: "sales.lead.delete", userId: actorId, entityType: "Lead", entityId: leadId,
        detail: { meta: { status: lead.status } },
      }, tx);
      return null;
    }, { isolationLevel: "Serializable" });
    if (failure) return { success: false, error: failure };

    revalidatePath("/sales");
    return { success: true, message: "Đã xóa cơ hội bán hàng!" };
  } catch (error) {
    console.error("Error deleting lead:", error);
    return { success: false, error: "Lỗi hệ thống khi xóa cơ hội bán hàng" };
  }
}

export async function cancelLeadItemAction(
  leadId: string,
  leadItemId: string,
  cancelReason?: string
) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.edit", leadId);


  try {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: { items: true },
    });
    if (!lead) return { success: false, error: "Không tìm thấy cơ hội bán hàng" };

    const item = lead.items.find((it) => it.id === leadItemId);
    if (!item) return { success: false, error: "Không tìm thấy dòng dịch vụ" };

    // Giai đoạn NEW hoặc QUALIFYING: Xóa cứng ngay lập tức không cần lý do
    if (lead.status === LeadStatus.NEW || lead.status === LeadStatus.QUALIFYING) {
      await prisma.leadItem.delete({ where: { id: leadItemId } });

      // Tính lại giá trị deal
      const remaining = lead.items.filter((it) => it.id !== leadItemId && it.status !== "REMOVED");
      const newSubtotal = remaining.reduce((sum, it) => sum + Number(it.amount), 0);
      const discountAmount = Math.round((newSubtotal * (lead.discountPercent || 0)) / 100);
      const afterDiscount = newSubtotal - discountAmount;
      const vatAmount = Math.round((afterDiscount * (lead.vatPercent || 0)) / 100);
      const newTotal = afterDiscount + vatAmount;

      await prisma.lead.update({
        where: { id: leadId },
        data: { value: BigInt(newTotal) },
      });

      revalidatePath("/sales");
      return { success: true, message: "Đã xóa dịch vụ thành công", hardDeleted: true };
    }

    // Giai đoạn QUOTED trở đi: Bắt buộc có lý do hủy và chuyển sang REMOVED
    if (!cancelReason || cancelReason.trim() === "") {
      return { success: false, error: "Bắt buộc nhập lý do hủy dịch vụ ở giai đoạn đã phát hành báo giá" };
    }

    const updatedItem = await prisma.leadItem.update({
      where: { id: leadItemId },
      data: {
        status: "REMOVED",
        cancelReason: cancelReason.trim(),
        cancelledAt: new Date(),
        cancelledById: session.user.id,
      },
    });

    const remainingActive = lead.items.filter((it) => it.id !== leadItemId && it.status !== "REMOVED");
    const newSubtotal = remainingActive.reduce((sum, it) => sum + Number(it.amount), 0);
    const discountAmount = Math.round((newSubtotal * (lead.discountPercent || 0)) / 100);
    const afterDiscount = newSubtotal - discountAmount;
    const vatAmount = Math.round((afterDiscount * (lead.vatPercent || 0)) / 100);
    const newTotal = afterDiscount + vatAmount;

    await prisma.lead.update({
      where: { id: leadId },
      data: { value: BigInt(newTotal) },
    });

    await audit({
      userId: session.user.id,
      action: "lead.cancelItem",
      entityType: "Lead",
      entityId: leadId,
      detail: `Hủy dịch vụ [${item.serviceName}] - Lý do: ${cancelReason.trim()}`,
    });

    revalidatePath("/sales");
    return {
      success: true,
      message: "Đã loại bỏ dịch vụ và lưu vết lý do",
      item: {
        ...updatedItem,
        unitPrice: Number(updatedItem.unitPrice),
        amount: Number(updatedItem.amount),
      },
      hardDeleted: false,
    };
  } catch (error) {
    console.error("Error cancelling lead item:", error);
    return { success: false, error: "Không thể hủy dòng dịch vụ" };
  }
}

export async function restoreLeadItemAction(leadId: string, leadItemId: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.edit", leadId);


  try {
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      include: { items: true },
    });
    if (!lead) return { success: false, error: "Không tìm thấy cơ hội bán hàng" };

    const item = lead.items.find((it) => it.id === leadItemId);
    if (!item) return { success: false, error: "Không tìm thấy dòng dịch vụ" };

    const updatedItem = await prisma.leadItem.update({
      where: { id: leadItemId },
      data: {
        status: "ACTIVE",
        cancelReason: null,
        cancelledAt: null,
        cancelledById: null,
      },
    });

    const activeItems = lead.items.filter((it) => it.id === leadItemId || it.status !== "REMOVED");
    const newSubtotal = activeItems.reduce((sum, it) => sum + Number(it.amount), 0);
    const discountAmount = Math.round((newSubtotal * (lead.discountPercent || 0)) / 100);
    const afterDiscount = newSubtotal - discountAmount;
    const vatAmount = Math.round((afterDiscount * (lead.vatPercent || 0)) / 100);
    const newTotal = afterDiscount + vatAmount;

    await prisma.lead.update({
      where: { id: leadId },
      data: { value: BigInt(newTotal) },
    });

    await audit({
      userId: session.user.id,
      action: "lead.restoreItem",
      entityType: "Lead",
      entityId: leadId,
      detail: `Khôi phục lại dịch vụ [${item.serviceName}]`,
    });

    revalidatePath("/sales");
    return {
      success: true,
      message: "Đã khôi phục dịch vụ",
      item: {
        ...updatedItem,
        unitPrice: Number(updatedItem.unitPrice),
        amount: Number(updatedItem.amount),
      },
    };
  } catch (error) {
    console.error("Error restoring lead item:", error);
    return { success: false, error: "Không thể khôi phục dòng dịch vụ" };
  }
}

export async function getLeadActivityLogsAction(leadId: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập", data: [] };
  }
  await requireLeadAccess(session.user.id, session.user.role, "sales.view", leadId);


  try {
    const logs = await prisma.auditLog.findMany({
      where: { entityType: "Lead", entityId: leadId },
      select: { id: true, createdAt: true, action: true, detail: true, user: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    });

    return {
      success: true,
      data: logs.map((log) => {
        const { actionLabel, summary } = formatAuditLogForDisplay(log, "lead");
        return { id: log.id, createdAt: log.createdAt.toISOString(), user: log.user, actionLabel, displaySummary: summary };
      }),
    };
  } catch (error) {
    console.error("Error fetching lead activity logs:", error);
    return { success: false, error: "Không thể lấy lịch sử", data: [] };
  }
}
