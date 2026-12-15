import { determineWorkFrequency } from "@/modules/sales/lib/billing-cycle-helper";
import { resolveRecurringInvoicePricing, type RecurringPricingContract } from "@/modules/finance/recurring-invoice";
import { createHash } from "node:crypto";
import { suggestedRecurringFee } from "./recurring-fee";
import { contractActivationBlockReason } from "./activation";
import { contractDateErrors } from "./date-validation";
import { contractRequiredErrors } from "./required-fields";
import { contractTotals } from "./totals";
import { outstandingInvoiceWhere } from "@/modules/finance/invoice-query";
import "server-only";
import { lockCustomerLifecycle, writeCustomerStatus } from "@/modules/crm/status-history";
import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { audit } from "@/lib/audit";
import { saveFile } from "@/lib/storage";
import { validateUploadBatch } from "@/lib/storage/constants";
import { getCustomerScopeWhere, hasEffectivePermission, requirePermission } from "@/lib/rbac";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { readVietnameseMoney } from "@/lib/money-words";
import { addendumCode, extractCompanyShortName, generateContractCode } from "./contract-code";
import type { ContractInput, ContractItemInput, ContractNoteInput } from "./schema";
import type { Actor } from "@/lib/actor";
import { renderContractDocxFrom, type ContractDocxInput } from "@/lib/contract/docx";

import { resolveTemplateBuffer } from "@/lib/doc-template/store";
import { notify } from "@/lib/push";
import { addContractMonths, contractDate, documentEnd, documentStart, effectiveContractDocuments, isAddendumParentAt, renewalTerm, selectEffectiveAddenda } from "./lifecycle";
import { linkCoveredService, serviceContractCoverage, suspendUncoveredService, UNCOVERED_SERVICE_REASON } from "./service-coverage";

export function periodQty(period: string | null | undefined): number {
  const n = parseInt(String(period ?? "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

export function computeTotals(items: ContractItemInput[], vatPercent: number, discountPercent = 0) {
  const withAmount = items.map((it) => ({
    ...it,
    amount: BigInt(it.unitPrice) * BigInt(periodQty(it.period))
  }));
  const totals = contractTotals(withAmount.reduce((s, it) => s + it.amount, 0n), vatPercent, discountPercent);
  return { withAmount, ...totals, amountInWords: readVietnameseMoney(totals.grossFee) };
}

function addMonths(d: Date, months: number): Date {
  return addContractMonths(d, months);
}

export async function suggestContractCode(customerId: string): Promise<string> {
  const [cust, companyProfile] = await Promise.all([
    prisma.customer.findUnique({ where: { id: customerId }, select: { fileCode: true, name: true } }),
    prisma.companyProfile.findFirst({ select: { name: true } }),
  ]);
  const shortName = extractCompanyShortName(companyProfile?.name);
  const custCode = cust?.fileCode || "KH001";
  const existingCount = await prisma.contract.count({
    where: { customerId, docType: "HOP_DONG", deletedAt: null },
  });
  return generateContractCode(shortName, custCode, existingCount + 1);
}

async function assertCustomerInScope(actor: Actor, customerId: string) {
  const scopeWhere = await getCustomerScopeWhere({ userId: actor.userId, role: actor.role });
  const cust = await prisma.customer.findFirst({
    where: { id: customerId, ...scopeWhere },
    select: { id: true },
  });
  if (!cust) throw new ForbiddenError("Bạn không có quyền trên khách hàng này.");
}

export async function getAddendumChoices(actor: Actor, customerId: string) {
  await assertCustomerInScope(actor, customerId);
  return prisma.contract.findMany({ where: { customerId, docType: "HOP_DONG", status: "ACTIVE", deletedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, contractCode: true } });
}

export async function getAddendumBase(actor: Actor, customerId: string, parentId?: string, at = new Date()) {
  const scopeWhere = await getCustomerScopeWhere({ userId: actor.userId, role: actor.role });
  const parent = await prisma.contract.findFirst({
    where: {
      customerId,
      ...(parentId ? { id: parentId } : {}),
      docType: "HOP_DONG",
      status: "ACTIVE",
      deletedAt: null,
      customer: scopeWhere,
    },
    orderBy: [{ signedAt: "desc" }, { createdAt: "desc" }],
    include: { items: { orderBy: { order: "asc" } }, children: { where: { deletedAt: null, status: "ACTIVE", docType: "PHU_LUC" }, include: { items: { orderBy: { order: "asc" } } } } },
  });
  if (!parent) return null;
  if (!isAddendumParentAt(parent, at)) return null;

  const { replacement } = selectEffectiveAddenda(parent.children, at);
  const source = replacement ?? parent;
  const vatPercent = source.vatPercent ?? parent.vatPercent;
  const count = await prisma.contract.count({ where: { parentContractId: parent.id, deletedAt: null } });
  return {
    parentId: parent.id,
    refContractNo: parent.contractCode ?? "",
    refContractDate: parent.signedAt ? parent.signedAt.toISOString().slice(0, 10) : "",
    customerRep: parent.customerRep ?? "",
    customerRepGender: parent.customerRepGender ?? "Ông",
    customerRepTitle: parent.customerRepTitle ?? "",
    partyAPhone: parent.partyAPhone ?? "",
    addendumNo: addendumCode(parent.contractCode, count),
    contractType: parent.contractType,
    billingCycle: source.billingCycle ?? parent.billingCycle,
    vatPercent,
    items: source.items.map((item) => ({
      name: item.name, unit: item.unit ?? "", period: item.period ?? "1", applicablePeriod: item.applicablePeriod,
      serviceCatalogId: item.serviceCatalogId, unitPrice: item.unitPrice.toString(),
      oldUnitPrice: item.unitPrice.toString(), oldVatPercent: item.newVatPercent ?? vatPercent ?? undefined,
      newVatPercent: item.newVatPercent ?? vatPercent ?? undefined,
    })),
  };
}


export async function canReceiveContractNotification(userId: string, customerId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { role: true } });
  if (!user || !await hasEffectivePermission(userId, "contracts.view", user.role)) return false;
  const scope = await getCustomerScopeWhere({ userId, role: user.role });
  return !!await prisma.customer.findFirst({ where: { AND: [{ id: customerId }, scope] }, select: { id: true } });
}

export async function updateContractBillingSchedule(actor: Actor, id: string, input: Pick<ContractInput, "billingCycle" | "recurringNetFee">) {
  await requirePermission(actor.userId, actor.role, "contracts.edit");
  const contract = await prisma.contract.findFirst({ where: { id, deletedAt: null } });
  if (!contract) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, contract.customerId);
  await prisma.$transaction(async (tx) => {
    await lockCustomerLifecycle(tx, contract.customerId);
    const current = await tx.contract.findUniqueOrThrow({ where: { id, deletedAt: null } });
    if (current.contractType !== "DINH_KY" || current.status !== "DRAFT") {
      throw new ValidationError("Chỉ cấu hình thu phí trên hợp đồng định kỳ đang soạn.");
    }
    if (input.recurringNetFee != null && (!input.billingCycle || (!current.effectiveAt && !current.serviceStartAt))) {
      throw new ValidationError("Chọn chu kỳ thu phí và ngày bắt đầu trước khi thiết lập phí mỗi kỳ.");
    }
    await tx.contract.update({ where: { id }, data: input });
    await tx.auditLog.create({ data: {
      userId: actor.userId, action: "contract.billingSchedule", entityType: "Contract", entityId: id,
      detail: JSON.stringify({
        before: { cycle: current.billingCycle, fee: current.recurringNetFee?.toString() ?? null },
        after: { cycle: input.billingCycle, fee: input.recurringNetFee?.toString() ?? null },
      }),
    } });
  });
}

export async function getCustomerUncontractedServices(actor: Actor, customerId: string, type: "DINH_KY" | "VU_VIEC") {
  await requirePermission(actor.userId, actor.role, "contracts.create");
  await assertCustomerInScope(actor, customerId);
  const [services, booked, yearly] = await Promise.all([
    prisma.customerService.findMany({
      where: { customerId, status: { not: "ENDED" } },
      include: { serviceCatalog: true },
    }),
    prisma.contractServiceItem.findMany({
      where: { contract: { customerId, status: { in: ["ACTIVE", "DRAFT"] }, deletedAt: null } },
      select: { serviceCatalogId: true, applicablePeriod: true, contract: { select: { contractCode: true } } },
    }),
    type === "VU_VIEC" ? prisma.leadItem.findMany({
      where: { status: "ACTIVE", lead: { linkedCustomerId: customerId, status: "WON", deletedAt: null },
        serviceCatalog: { OR: [{ code: "KT-BCTC-QTN" }, { serviceType: "YEARLY" }] } },
      orderBy: { createdAt: "desc" },
    }) : [],
  ]);
  const rows = services.flatMap((service) => {
    const catalog = service.serviceCatalog;
    if (!catalog.active) return [];
    const annual = catalog.code === "KT-BCTC-QTN" || catalog.serviceType === "YEARLY";
    const oneOff = annual || service.billingCycle === "VU_VIEC";
    if ((type === "VU_VIEC") !== oneOff) return [];
    const unit = oneOff ? "Lần" : service.billingCycle === "QUY" ? "Quý" : service.billingCycle === "NAM" ? "Năm" : "Tháng";
    return [{
      name: catalog.name, serviceCatalogId: catalog.id, unit, period: "1",
      unitPrice: (service.negotiatedPrice ?? catalog.basePrice).toString(),
      applicablePeriod: null as string | null,
      annual,
    }];
  });
  const eligible = rows.flatMap((row) => row.annual
    ? yearly.filter((item, index) => item.serviceCatalogId === row.serviceCatalogId &&
        /^\d{4}$/.test(item.applicablePeriod ?? "") &&
        yearly.findIndex((other) => other.serviceCatalogId === item.serviceCatalogId && other.applicablePeriod === item.applicablePeriod) === index)
      .map((item) => ({ ...row, applicablePeriod: item.applicablePeriod, unitPrice: item.unitPrice.toString() }))
    : [row]);
  return eligible.map(({ annual, ...row }) => {
    const existing = booked.find((item) => item.serviceCatalogId === row.serviceCatalogId &&
      (!annual || item.applicablePeriod === row.applicablePeriod));
    return { ...row, reserved: !!existing, contractCode: existing?.contract.contractCode ?? null };
  });
}

async function validateAnnualServiceItems(db: Prisma.TransactionClient,
  items: readonly Pick<ContractItemInput, "serviceCatalogId" | "applicablePeriod" | "name">[]) {
  const catalogIds = items.flatMap((item) => item.serviceCatalogId ? [item.serviceCatalogId] : []);
  if (!catalogIds.length) return new Set<string>();
  const annual = await db.serviceCatalog.findMany({ where: { id: { in: catalogIds },
    OR: [{ code: "KT-BCTC-QTN" }, { serviceType: "YEARLY" }] }, select: { id: true } });
  const annualIds = new Set(annual.map((entry) => entry.id));
  const years = new Set<string>();
  for (const item of items) {
    if (!item.serviceCatalogId || !annualIds.has(item.serviceCatalogId)) continue;
    const year = item.applicablePeriod ?? "";
    const key = `${item.serviceCatalogId}:${year}`;
    const error = !/^\d{4}$/.test(year) ? `Nhập niên độ cho “${item.name}”.`
      : years.has(key) ? `Dịch vụ “${item.name}” bị trùng niên độ.` : null;
    if (error) throw new ValidationError(error, { items: error });
    years.add(key);
  }
  return annualIds;
}

export async function saveContract(actor: Actor, input: ContractInput) {
  await requirePermission(actor.userId, actor.role, input.id ? "contracts.edit" : "contracts.create");
  await assertCustomerInScope(actor, input.customerId);

  const cust = await prisma.customer.findUnique({
    where: { id: input.customerId },
    select: { customerType: true }
  });
  if (!cust) throw new NotFoundError("Không tìm thấy khách hàng.");

  if (input.docType === "HOP_DONG") {
    input.templateKind = input.contractType === "VU_VIEC" ? "oneoff" : "company";
  } else if (input.docType === "PHU_LUC") {
    // Chuẩn hóa duy nhất 1 mẫu phụ lục hợp đồng chuẩn
    input.templateKind = "addendum";
  }


  const existing = input.id
    ? await prisma.contract.findFirst({ where: { id: input.id, deletedAt: null }, include: { items: true } })
    : null;
  if (input.id && !existing) throw new NotFoundError("Không tìm thấy hợp đồng.");
  if (existing) {
    await assertCustomerInScope(actor, existing.customerId);
    if (existing.customerId !== input.customerId || existing.docType !== input.docType || existing.parentContractId !== input.parentContractId) {
      throw new ValidationError("Không thể đổi khách hàng, loại văn bản hoặc hợp đồng gốc của hồ sơ đã tạo.");
    }
    if (["RENEWED", "TERMINATED", "EXPIRED"].includes(existing.status ?? "")) {
      throw new ValidationError("Hợp đồng đã đóng kỳ; vui lòng lập hồ sơ mới để giữ nguyên lịch sử.");
    }
  }
  if (existing?.status === "ACTIVE") {
    throw new ForbiddenError("Hợp đồng đang hiệu lực chỉ được cập nhật ghi chú; thông tin hợp đồng đã khóa.");
  }
  if (input.docType === "PHU_LUC") {
    if (!input.parentContractId) throw new ValidationError("Phụ lục phải gắn với hợp đồng chính.");
    const parent = await prisma.contract.findFirst({ where: { id: input.parentContractId, deletedAt: null } });
    if (!parent || parent.docType !== "HOP_DONG" || parent.customerId !== input.customerId || parent.status !== "ACTIVE") {
      throw new ValidationError("Chọn hợp đồng chính đang hiệu lực của cùng khách hàng.");
    }
    input.contractType = parent.contractType === "VU_VIEC" ? "VU_VIEC" : "DINH_KY";
    input.customerRep = parent.customerRep;
    input.customerRepGender = parent.customerRepGender;
    input.customerRepTitle = parent.customerRepTitle;
    input.partyAPhone = parent.partyAPhone;
    input.dhpEntity = parent.dhpEntity === "dai-ly-thue" ? "dai-ly-thue" : "ke-toan";
    input.serviceStartAt = null;
    input.expireAt = parent.expireAt;
    input.serviceEndAt ??= documentEnd(parent);
    input.refContractNo = parent.contractCode;
    input.refContractDate = parent.signedAt;
    if (existing?.contractCode) input.contractCode = existing.contractCode;
    const start = documentStart(input);
    const end = documentEnd({ ...input, terminationDate: null });
    const parentEnd = documentEnd(parent);
    if (!start || !isAddendumParentAt(parent, start) ||
      (parentEnd && (contractDate(start) > contractDate(parentEnd) || (end && contractDate(end) > contractDate(parentEnd))))) {
      throw new ValidationError("Thời hạn phụ lục phải nằm trong thời hạn hợp đồng gốc.");
    }
  } else if (!existing && input.parentContractId) {
    throw new ValidationError("Dùng thao tác Tái ký để tạo hợp đồng kế tiếp có liên kết phả hệ.");
  }


  if (input.docType === "HOP_DONG" && input.contractType === "VU_VIEC") {
    input.serviceStartAt = null;
    input.billingCycle = null;
    input.recurringNetFee = null;
    if (input.items.some((item) => ["Tháng", "Quý", "Năm"].includes(item.unit))) {
      throw new ValidationError("Hợp đồng vụ việc chỉ nhận dòng dịch vụ tính phí một lần.");
    }
  }
  const fieldErrors = { ...contractRequiredErrors(input), ...contractDateErrors(input) };
  const fieldError = Object.values(fieldErrors)[0];
  if (fieldError) throw new ValidationError(fieldError, fieldErrors);
  await validateAnnualServiceItems(prisma, input.items);

  const discountPercent = input.discountPercent ?? existing?.discountPercent ?? 0;
  const totals = computeTotals(input.items, input.vatPercent, discountPercent);
  const recurringNetFee = input.recurringNetFee === undefined && !input.id &&
    input.contractType === "DINH_KY" && (input.effectiveAt || input.serviceStartAt)
    ? suggestedRecurringFee(input.items, input.billingCycle)
    : input.recurringNetFee;
  const nextReviewDate =
    input.contractType === "DINH_KY" && input.serviceStartAt ? addMonths(input.serviceStartAt, 12) : null;

  const scalar = {
    customerId: input.customerId,
    docType: input.docType,
    contractType: input.contractType,
    templateKind: input.templateKind,
    contractCode: input.contractCode,
    abbr: input.abbr,
    vatPercent: input.vatPercent,
    discountPercent,
    ...(input.billingCycle !== undefined ? { billingCycle: input.billingCycle } : {}),
    ...(recurringNetFee !== undefined ? { recurringNetFee } : {}),
    ...(input.paymentTerms !== undefined ? { paymentTerms: input.paymentTerms } : {}),
    signedAt: input.signedAt,
    effectiveAt: input.effectiveAt,
    expireAt: input.expireAt,
    serviceStartAt: input.serviceStartAt,
    serviceEndAt: input.serviceEndAt,
    employeeRange: input.employeeRange,
    nextReviewDate,
    customerRep: input.customerRep,
    customerRepGender: input.customerRepGender,
    customerRepTitle: input.customerRepTitle,
    partyAPhone: input.partyAPhone,
    dhpEntity: input.dhpEntity,
    netFee: totals.netFee,
    vatFee: totals.vatFee,
    grossFee: totals.grossFee,
    amountInWords: totals.amountInWords,
    note: input.note,
    parentContractId: input.parentContractId,
    refContractNo: input.refContractNo,
    refContractDate: input.refContractDate,
    addendumContent: input.addendumContent,
    accumulateToParent: input.accumulateToParent,
  };

  const itemsCreate = totals.withAmount.map((it, i) => ({
    order: i,
    name: it.name,
    unit: it.unit,
    period: it.period,
    unitPrice: BigInt(it.unitPrice),
    amount: it.amount,
    oldUnitPrice: it.oldUnitPrice != null ? BigInt(Math.round(it.oldUnitPrice)) : null,
    oldVatPercent: it.oldVatPercent ?? null,
    newVatPercent: it.newVatPercent ?? null,
    serviceCatalogId: it.serviceCatalogId || null,
    applicablePeriod: it.applicablePeriod || null,
    scopeIncluded: it.scopeIncluded ?? null,
    scopeExcluded: it.scopeExcluded ?? null,
    documentVolume: it.documentVolume ?? null,
  }));

  const contract = await prisma.$transaction(async (tx) => {
    if (existing) {
      await lockCustomerLifecycle(tx, existing.customerId);
      const c = await tx.contract.update({
        where: { id: existing.id, status: existing.status, deletedAt: null },
        data: scalar,
      });
      await tx.contractServiceItem.deleteMany({ where: { contractId: existing.id } });
      if (itemsCreate.length) {
        await tx.contractServiceItem.createMany({
          data: itemsCreate.map((it) => ({ ...it, contractId: existing.id }))
        });
      }
      // Replacing draft rows must not leave handover links pointing to deleted items.
      if (existing.status === "DRAFT" && existing.sourceLeadId) {
        await tx.customerServiceContractLink.deleteMany({ where: { contractId: existing.id, status: "INACTIVE" } });
        const rows = await tx.contractServiceItem.findMany({ where: { contractId: existing.id, serviceCatalogId: { not: null } } });
        for (const row of rows) {
          const service = await tx.customerService.findUnique({ where: { customerId_serviceCatalogId: {
            customerId: existing.customerId, serviceCatalogId: row.serviceCatalogId!,
          } } });
          if (service) await tx.customerServiceContractLink.create({ data: {
            customerServiceId: service.id, contractId: existing.id, contractServiceItemId: row.id,
            status: "INACTIVE", createdById: actor.userId,
          } });
        }
      }
      return c;
    }
    await lockCustomerLifecycle(tx, input.customerId);
    if (input.docType === "PHU_LUC" && input.parentContractId) {
      const parent = await tx.contract.findUniqueOrThrow({ where: { id: input.parentContractId, deletedAt: null } });
      if (parent.status !== "ACTIVE") throw new ValidationError("Hợp đồng gốc không còn hiệu lực.");
      const count = await tx.contract.count({ where: { parentContractId: parent.id, docType: "PHU_LUC" } });
      scalar.contractCode = addendumCode(parent.contractCode, count);
    }
    return tx.contract.create({
      data: { ...scalar, status: "DRAFT", items: { create: itemsCreate } },
    });
  });

  const before = existing
    ? { netFee: existing.netFee?.toString() ?? null, grossFee: existing.grossFee?.toString() ?? null, vatPercent: existing.vatPercent, billingCycle: existing.billingCycle, recurringNetFee: existing.recurringNetFee?.toString() ?? null, paymentTerms: existing.paymentTerms }
    : null;
  const after = { netFee: totals.netFee.toString(), grossFee: totals.grossFee.toString(), vatPercent: input.vatPercent, billingCycle: contract.billingCycle, recurringNetFee: contract.recurringNetFee?.toString() ?? null, paymentTerms: contract.paymentTerms };
  await audit({
    userId: actor.userId,
    action: existing ? "contract.update" : "contract.create",
    entityType: "Contract",
    entityId: contract.id,
    detail: JSON.stringify({ code: input.contractCode, before, after }),
  });

  if (!existing) {
    const customer = await prisma.customer.findUnique({
      where: { id: input.customerId },
      select: { name: true, assigneeId: true },
    });

    const salesDept = await prisma.department.findFirst({
      where: { code: { in: ["SALES", "KD", "KINH_DOANH"] } },
      select: { managerId: true },
    });

    const salesManagers = await prisma.user.findMany({
      where: {
        role: "MANAGER",
        department: { code: { in: ["SALES", "KD", "KINH_DOANH"] } },
        active: true,
      },
      select: { id: true },
    });

    const candidateRecipients = [
      salesDept?.managerId,
      ...salesManagers.map((m) => m.id),
      customer?.assigneeId,
    ].filter((uid): uid is string => !!uid && uid !== actor.userId);

    const uniqueRecipients = [...new Set(candidateRecipients)];
    const label = contract.docType === "PHU_LUC" ? "Phụ lục" : "Hợp đồng";
    for (const uid of uniqueRecipients) {
      if (!await canReceiveContractNotification(uid, contract.customerId)) continue;
      await notify(uid, {
        title: label + " dự thảo chờ hoàn tất ký kết",
        body: `${label} ${contract.contractCode || contract.id} của khách hàng ${customer?.name || "khách hàng"} đã được lập dự thảo. Vui lòng đôn đốc ký kết để kích hoạt dịch vụ.`,
        link: `/contracts/${contract.id}`,
        type: "CONTRACT_DRAFT_PENDING",
        dedupeKey: `contract:${contract.id}:draft:${uid}`,
      });
    }
  }


  return contract;
}

export async function latestReplaceAddendum(contractId: string, at = new Date()) {
  const children = await prisma.contract.findMany({
    where: { parentContractId: contractId, deletedAt: null, docType: "PHU_LUC", status: "ACTIVE" },
    include: { items: { orderBy: { order: "asc" } } },
  });
  return selectEffectiveAddenda(children, at).replacement;
}

export async function recurringContractValue(contract: Omit<RecurringPricingContract, "children"> & { id: string; signedAt: Date | null }, asOf = new Date()) {
  const children = await prisma.contract.findMany({
    where: { parentContractId: contract.id, docType: "PHU_LUC", deletedAt: null, status: "ACTIVE" },
    include: { items: true },
  });
  const pricing = { ...contract, children };
  const start = documentStart(contract);
  const end = documentEnd(contract);
  if (!start) return { currentNet: null, committedGross: null };

  const startMonth = contractDate(start).slice(0, 7);
  const cursor = new Date(startMonth + "-01T00:00:00Z");
  const today = contractDate(asOf);
  const endDate = end ? contractDate(end) : null;
  const lastMonth = (endDate ?? today).slice(0, 7);
  const cycle = contract.billingCycle === "NAM" ? 12 : contract.billingCycle === "QUY" ? 3 : 1;
  let currentNet: bigint | null = null;
  let committedGross: bigint | null = endDate ? 0n : null;

  for (let index = 0; index < 1200; index += 1) {
    const period = cursor.toISOString().slice(0, 7);
    if (period > lastMonth) return { currentNet, committedGross };
    cursor.setUTCMonth(cursor.getUTCMonth() + cycle);
    const fee = resolveRecurringInvoicePricing(pricing, period);
    if (!fee.success) committedGross = null;
    else if (committedGross != null) committedGross += fee.gross;
    if (period <= today.slice(0, 7) && today.slice(0, 7) < cursor.toISOString().slice(0, 7) &&
      today >= contractDate(start) && (!endDate || today <= endDate) && fee.success) currentNet = fee.net;
  }
  return { currentNet, committedGross: null };
}

export async function effectiveGrossFee(contract: { id: string; grossFee: bigint | null }): Promise<bigint> {
  const children = await prisma.contract.findMany({
    where: { parentContractId: contract.id, deletedAt: null, docType: "PHU_LUC", status: "ACTIVE" },
  });
  const { replacement, additions } = selectEffectiveAddenda(children, new Date());
  return (replacement?.grossFee ?? contract.grossFee ?? 0n) + additions.reduce((sum, d) => sum + (d.grossFee ?? 0n), 0n);
}

export async function customerContractValue(customerId: string): Promise<bigint> {
  const mains = await prisma.contract.findMany({
    where: { customerId, deletedAt: null, docType: "HOP_DONG", status: "ACTIVE" },
  });
  let total = 0n;
  for (const m of mains) {
    const start = documentStart(m);
    const end = documentEnd(m);
    const today = contractDate(new Date());
    if ((start && contractDate(start) > today) || (end && contractDate(end) < today)) continue;
    total += await effectiveGrossFee(m);
  }
  return total;
}

export async function renewContract(actor: Actor, id: string) {
  await requirePermission(actor.userId, actor.role, "contracts.create");
  const old = await prisma.contract.findFirst({ where: { id, deletedAt: null }, include: { items: true } });
  if (!old) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, old.customerId);

  const created = await prisma.$transaction(async (tx) => {
    // Serialize renewal requests for this lineage without changing the old term.
    await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${id} FOR UPDATE`;
    const source = await tx.contract.findFirst({ where: { id, deletedAt: null }, include: { items: { orderBy: { order: "asc" } } } });
    if (!source || source.docType !== "HOP_DONG" || !["ACTIVE", "EXPIRED"].includes(source.status ?? "")) {
      throw new ValidationError("Chỉ tái ký hợp đồng chính đang hiệu lực hoặc đã hết hạn.");
    }
    const successor = await tx.contract.findFirst({ where: { parentContractId: id, docType: "HOP_DONG", deletedAt: null, status: { in: ["DRAFT", "ACTIVE"] } } });
    if (successor) return successor;
    const term = renewalTerm({ ...source, serviceEndAt: source.expireAt ? null : source.serviceEndAt });
    const children = await tx.contract.findMany({ where: { parentContractId: id, docType: "PHU_LUC", deletedAt: null, status: "ACTIVE" }, include: { items: { orderBy: { order: "asc" } } } });
    const { replacement, additions } = selectEffectiveAddenda(children, term.reference);
    const fee = replacement ?? source;
    const components = [fee, ...additions];
    if (components.some((doc) => doc.contractType !== source.contractType || doc.vatPercent !== fee.vatPercent || doc.currency !== source.currency ||
      (doc.billingCycle && doc.billingCycle !== (fee.billingCycle ?? source.billingCycle)))) {
      throw new ValidationError("Các phụ lục khác thuế suất, tiền tệ hoặc chu kỳ; cần chuẩn hóa trước khi gộp tái ký.");
    }
    const srcItems = components.flatMap((doc) => doc.items).map((item) => {
      if (source.contractType !== "DINH_KY") return item;
      const unit = item.unit?.trim().toLocaleLowerCase("vi");
      const period = unit === "tháng" ? "12" : unit === "quý" ? "4" : unit === "năm" ? "1" : item.period;
      return { ...item, period };
    });
    const totals = computeTotals(srcItems.map((it) => ({ ...it, oldUnitPrice: null, unit: it.unit ?? "Tháng", period: it.period ?? "" })), fee.vatPercent ?? 0);
    const recurringNetFee = components.every((doc) => doc.recurringNetFee != null)
      ? components.reduce((sum, doc) => sum + doc.recurringNetFee!, 0n) : null;
    return tx.contract.create({
      data: {
        customerId: source.customerId,
        docType: "HOP_DONG",
        contractType: source.contractType,
        templateKind: source.contractType === "VU_VIEC" ? "oneoff" : "company",
        status: "DRAFT",
        parentContractId: old.id,
        contractCode: null,
        vatPercent: fee.vatPercent,
        netFee: totals.netFee,
        vatFee: totals.vatFee,
        grossFee: totals.grossFee,
        amountInWords: totals.amountInWords,
        billingCycle: fee.billingCycle ?? source.billingCycle,
        recurringNetFee,
        paymentTerms: fee.paymentTerms ?? source.paymentTerms,
        currency: source.currency,
        abbr: source.abbr,
        employeeRange: source.employeeRange,
        customerRep: source.customerRep,
        customerRepGender: source.customerRepGender,
        customerRepTitle: source.customerRepTitle,
        partyAPhone: source.partyAPhone,
        dhpEntity: source.dhpEntity,
        dhpRep: source.dhpRep,
        dhpRepTitle: source.dhpRepTitle,
        effectiveAt: term.start,
        serviceStartAt: source.contractType === "VU_VIEC" ? null : term.start,
        expireAt: term.end,
        serviceEndAt: term.end,
        nextReviewDate: term.end,
        items: {
          create: srcItems.map((it, i) => ({
            order: i,
            name: it.name,
            unit: it.unit,
            period: it.period,
            unitPrice: it.unitPrice,
            amount: it.unitPrice * BigInt(periodQty(it.period)),
            serviceCatalogId: it.serviceCatalogId,
            scopeIncluded: it.scopeIncluded,
            scopeExcluded: it.scopeExcluded,
            applicablePeriod: it.applicablePeriod,
            documentVolume: it.documentVolume,
          }))
        },
      },
    });
  });
  await audit({ userId: actor.userId, action: "contract.renew", entityType: "Contract", entityId: old.id, detail: `Tái ký → HĐ mới ${created.id}` });
  return created;
}

export type ServiceActionOnContractTermination = {
  customerServiceId: string;
  action: "PAUSE" | "END";
  reason?: string;
};

async function terminationImpact(db: Prisma.TransactionClient, customerId: string, id: string, now: Date) {
  const docs = await db.contract.findMany({
    where: { customerId, status: "ACTIVE", deletedAt: null },
    include: { items: true },
  });
  const target = docs.find((doc) => doc.id === id);
  if (!target) throw new ValidationError("Chỉ thanh lý hợp đồng hoặc phụ lục đang ACTIVE.");
  const children = target.docType === "HOP_DONG" ? docs.filter((doc) => doc.docType === "PHU_LUC" && doc.parentContractId === id) : [];
  const ids = [id, ...children.map((doc) => doc.id)];
  const before = effectiveContractDocuments(docs, now);
  const after = effectiveContractDocuments(docs.filter((doc) => !ids.includes(doc.id)), now);
  const remaining = new Set(after.flatMap((doc) => doc.items.map((item) => item.serviceCatalogId)));
  const removed = before.filter((doc) => ids.includes(doc.id)).flatMap((doc) => doc.items.flatMap((item) =>
    item.serviceCatalogId && !remaining.has(item.serviceCatalogId) ? [item.serviceCatalogId] : []));
  const services = await db.customerService.findMany({
    where: { customerId, status: "ACTIVE", serviceCatalogId: { in: removed } },
    select: { id: true, serviceCatalog: { select: { name: true } } },
  });
  const invoices = await db.invoice.findMany({
    where: { contractId: { in: ids }, deletedAt: null, ...outstandingInvoiceWhere() },
    select: { amount: true, paidAmount: true, sentById: true },
  });
  const debt = invoices.reduce((total, invoice) => total + invoice.amount - invoice.paidAmount, 0n);
  const version = JSON.stringify([ids.sort(), services.map((service) => service.id).sort(), debt.toString()]);
  return { ids, children, services, debt, version, invoiceCount: invoices.length, invoicePublishers: invoices.map((invoice) => invoice.sentById) };
}

export async function previewContractTermination(actor: Actor, id: string) {
  await requirePermission(actor.userId, actor.role, "contracts.terminate");
  const contract = await prisma.contract.findFirst({ where: { id, deletedAt: null }, select: { customerId: true } });
  if (!contract) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, contract.customerId);
  const impact = await terminationImpact(prisma, contract.customerId, id, new Date());
  return { version: impact.version, debt: impact.debt.toString(), services: impact.services,
    children: impact.children.map((child) => child.contractCode ?? child.id) };
}

export async function terminateContract(
  actor: Actor,
  id: string,
  syncChurned: boolean,
  serviceActions: ServiceActionOnContractTermination[] = [],
  expectedVersion?: string
) {
  await requirePermission(actor.userId, actor.role, "contracts.terminate");
  const c = await prisma.contract.findFirst({
    where: { id, deletedAt: null },
    include: { customer: true, items: true, serviceLinks: true },
  });
  if (!c) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, c.customerId);
  if (syncChurned) throw new ValidationError("Dùng thao tác Ngưng dịch vụ trên hồ sơ khách hàng để ghi nhận bàn giao.");

  const now = new Date();
  const { debt: unpaidDebt, invoiceCount, invoicePublishers } = await prisma.$transaction(async (tx) => {
    await lockCustomerLifecycle(tx, c.customerId);
    const impact = await terminationImpact(tx, c.customerId, id, now);
    if (expectedVersion && expectedVersion !== impact.version) throw new ValidationError("Tác động thanh lý đã thay đổi. Hãy mở lại bản xem trước.");
    const actions = new Map(serviceActions.map((action) => [action.customerServiceId, action]));
    if (actions.size !== serviceActions.length || actions.size !== impact.services.length ||
        impact.services.some((service) => !actions.has(service.id))) {
      throw new ValidationError("Cần chọn xử lý đúng các dịch vụ bị ảnh hưởng.");
    }
    await tx.contract.updateMany({
      where: { id: { in: impact.ids }, status: "ACTIVE" },
      data: { status: "TERMINATED", terminationDate: now },
    });
    await tx.customerServiceContractLink.updateMany({
      where: { contractId: { in: impact.ids }, status: "ACTIVE" },
      data: { status: "INACTIVE", endDate: now },
    });
    for (const action of actions.values()) {
      if (!["PAUSE", "END"].includes(action.action)) throw new ValidationError("Dịch vụ không còn hợp đồng hiệu lực phải tạm dừng hoặc kết thúc.");
      await tx.customerService.update({
        where: { id: action.customerServiceId, customerId: c.customerId },
        data: {
          status: action.action === "END" ? "ENDED" : "PAUSED", active: false,
          ...(action.action === "END" ? { endDate: now } : {}),
          statusReason: action.reason || "Thanh lý hợp đồng",
          statusEffectiveAt: now, statusUpdatedById: actor.userId,
        },
      });
    }
    const impactedItems = await tx.contractServiceItem.findMany({
      where: { contractId: { in: c.parentContractId && c.docType === "PHU_LUC" ? [...impact.ids, c.parentContractId] : impact.ids }, serviceCatalogId: { not: null } },
      select: { serviceCatalogId: true },
    });
    await reconcileContractServices(tx, c.customerId,
      [...new Set(impactedItems.flatMap((item) => item.serviceCatalogId ? [item.serviceCatalogId] : []))],
      actor.userId, false);
    return impact;
  });

  await audit({
    userId: actor.userId,
    action: "contract.terminate",
    entityType: "Contract",
    entityId: id,
    detail: JSON.stringify({
      code: c.contractCode,
      syncChurned,
      unpaidInvoicesCount: invoiceCount,
      unpaidDebt: unpaidDebt.toString(),
      warning: unpaidDebt > 0n ? `Cảnh báo: Hợp đồng còn tồn đọng nợ chưa thu (${unpaidDebt.toString()} VND)` : "Đã đối soát công nợ",
    }),
  });
  const label = c.docType === "PHU_LUC" ? "Phụ lục" : "Hợp đồng";
  for (const uid of new Set([c.customer.assigneeId, c.customer.managerId, ...invoicePublishers])) {
    if (!uid) continue;
    const canReadContract = await canReceiveContractNotification(uid, c.customerId);
    if (!canReadContract && (!invoicePublishers.includes(uid) || !await hasEffectivePermission(uid, "finance.view"))) continue;
    await notify(uid, {
      title: label + " đã thanh lý",
      body: `${label} ${c.contractCode || id} của ${c.customer.name}.${unpaidDebt > 0n ? " Công nợ còn lại: " + unpaidDebt.toLocaleString("vi-VN") + " đ." : ""}`,
      link: canReadContract ? `/contracts/${id}` : "/finance", type: "CONTRACT_TERMINATED", dedupeKey: `contract:${id}:terminated:${uid}`,
    });
  }
}

export async function deleteContract(actor: Actor, id: string) {
  await requirePermission(actor.userId, actor.role, "contracts.delete");
  const c = await prisma.contract.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, customerId: true, status: true, contractCode: true, docType: true },
  });
  if (!c) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, c.customerId);

  if (c.status !== "DRAFT") throw new ForbiddenError("Chỉ có thể xóa hợp đồng nháp.");

  const kids = await prisma.contract.count({ where: { parentContractId: id, deletedAt: null } });
  if (kids > 0) throw new ForbiddenError("Hợp đồng còn phụ lục/bản tái ký — hãy xóa các mục con trước.");

  await prisma.contract.update({ where: { id, status: "DRAFT", deletedAt: null }, data: { deletedAt: new Date() } });
  await audit({ userId: actor.userId, action: "contract.delete", entityType: "Contract", entityId: id, detail: `${c.contractCode ?? "(chưa đặt số)"} · ${c.docType === "PHU_LUC" ? "Phụ lục" : "HĐ"}` });
}

export type FamilyNode = {
  id: string;
  contractCode: string | null;
  docType: string;
  status: string | null;
  grossFee: bigint | null;
  parentContractId: string | null;
  createdAt: Date;
};

export async function getContractFamily(actor: Actor, id: string): Promise<{ rootId: string; nodes: FamilyNode[] }> {
  const start = await prisma.contract.findFirst({ where: { id, deletedAt: null }, select: { id: true, parentContractId: true, customerId: true } });
  if (!start) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, start.customerId);

  let rootId = start.id;
  let parentId = start.parentContractId;
  const climbed = new Set<string>([start.id]);
  while (parentId && !climbed.has(parentId)) {
    climbed.add(parentId);
    const p = await prisma.contract.findFirst({ where: { id: parentId, deletedAt: null }, select: { id: true, parentContractId: true } });
    if (!p) break;
    rootId = p.id;
    parentId = p.parentContractId;
  }

  const nodes: FamilyNode[] = [];
  const visited = new Set<string>();
  const queue = [rootId];
  while (queue.length) {
    const nid = queue.shift()!;
    if (visited.has(nid)) continue;
    visited.add(nid);
    const node = await prisma.contract.findFirst({
      where: { id: nid, deletedAt: null },
      select: { id: true, contractCode: true, docType: true, status: true, grossFee: true, parentContractId: true, createdAt: true },
    });
    if (!node) continue;
    nodes.push(node as FamilyNode);
    const kids = await prisma.contract.findMany({ where: { parentContractId: nid, deletedAt: null }, select: { id: true } });
    for (const k of kids) queue.push(k.id);
  }
  return { rootId, nodes };
}

async function reconcileContractServices(
  tx: Prisma.TransactionClient,
  customerId: string,
  catalogIds: string[],
  actorId: string | null,
  closeMissing: boolean,
  now = new Date(),
) {
  if (!catalogIds.length) return;
  const docs = await tx.contract.findMany({
    where: { customerId, status: "ACTIVE", deletedAt: null },
    include: { items: true },
  });
  const coverage = serviceContractCoverage(docs, now);
  const effective = coverage.documents;
  const effectiveIds = new Set(effective.map((doc) => doc.id));
  const services = await tx.customerService.findMany({
    where: { customerId, serviceCatalogId: { in: catalogIds } },
    include: { contractLinks: true },
  });
  for (const service of services) {
    const covered = effective.flatMap((doc) => doc.items.filter((item) => item.serviceCatalogId === service.serviceCatalogId)
      .map((item) => ({ doc, item })))
      .sort((a, b) => Number(documentStart(b.doc)) - Number(documentStart(a.doc))
        || Number(b.doc.docType === "PHU_LUC") - Number(a.doc.docType === "PHU_LUC")
        || b.doc.id.localeCompare(a.doc.id) || b.item.order - a.item.order);
    for (const link of service.contractLinks) {
      const doc = docs.find((entry) => entry.id === link.contractId);
      if (!doc) continue;
      const matches = doc.items.some((item) => item.id === link.contractServiceItemId && item.serviceCatalogId === service.serviceCatalogId);
      if (!matches) continue;
      const start = documentStart(doc);
      if (start && contractDate(start) > contractDate(now)) continue;
      const end = documentEnd(doc);
      const replaced = effective.some((entry) => entry.docType === "PHU_LUC" && !entry.accumulateToParent &&
        entry.parentContractId === (doc.docType === "PHU_LUC" ? doc.parentContractId : doc.id)) &&
        (doc.docType === "HOP_DONG" || !doc.accumulateToParent);
      const status = effectiveIds.has(doc.id) ? "ACTIVE"
        : replaced && (!end || contractDate(end) >= contractDate(now)) ? "REPLACED" : "INACTIVE";
      if (status !== link.status) await tx.customerServiceContractLink.update({
        where: { id: link.id },
        data: { status, endDate: status === "ACTIVE" ? null : now },
      });
    }
    const winner = covered[0];
    if (winner) {
      await linkCoveredService(tx, service, coverage, actorId);
      const keepStopped = service.status === "ENDED" || (service.status === "PAUSED" && service.statusReason !== UNCOVERED_SERVICE_REASON);
      const cycle = winner.item.unit === "Quý" ? "QUY" : winner.item.unit === "Năm" ? "NAM"
        : winner.item.unit === "Tháng" ? "THANG" : "VU_VIEC";
      const frequency = determineWorkFrequency(cycle, winner.item.name);
      const startDate = documentStart(winner.doc);
      const endDate = winner.doc.serviceEndAt ?? documentEnd(winner.doc);
      if (service.negotiatedPrice === winner.item.unitPrice && service.billingCycle === cycle &&
        service.workFrequency === frequency && Number(service.startDate) === Number(startDate) &&
        Number(service.endDate) === Number(endDate) && (keepStopped ? !service.active : service.status === "ACTIVE" && service.active)) continue;
      await tx.customerService.update({
        where: { id: service.id },
        data: { negotiatedPrice: winner.item.unitPrice, billingCycle: cycle, workFrequency: frequency,
          startDate, endDate,
          ...(keepStopped ? { active: false } : { status: "ACTIVE", active: true,
            ...(service.status === "ACTIVE" ? {} : { statusReason: `Kích hoạt theo hợp đồng ${winner.doc.contractCode ?? winner.doc.id}`,
              statusEffectiveAt: now, statusUpdatedById: actorId }) }),
        },
      });
      if (!keepStopped && service.status !== "ACTIVE") await audit({ userId: actorId, action: "customer_service.status", entityType: "CustomerService", entityId: service.id,
        detail: `${service.status} → ACTIVE; hợp đồng ${winner.doc.contractCode ?? winner.doc.id}` }, tx);
    } else if (closeMissing && service.status === "ACTIVE") {
      await suspendUncoveredService(tx, service.id, actorId, now);
    } else if (service.active && service.status !== "ACTIVE") {
      await tx.customerService.update({ where: { id: service.id }, data: { active: false } });
    }
  }
}

export async function reconcileDueContractServices(now = new Date(), customerId?: string) {
  const candidates = await prisma.customerService.findMany({
    where: {
      ...(customerId ? { customerId } : {}),
      customer: { deletedAt: null },
      OR: [
        { status: "ACTIVE" }, { active: true },
        { status: "PENDING", contractLinks: { some: { contract: { status: "ACTIVE", deletedAt: null } } } },
        { status: "PAUSED", statusReason: UNCOVERED_SERVICE_REASON },
      ],
    },
    select: { customerId: true },
    distinct: ["customerId"],
  });
  for (const { customerId } of candidates) {
    await prisma.$transaction(async (tx) => {
      await lockCustomerLifecycle(tx, customerId);
      const services = await tx.customerService.findMany({
        where: { customerId },
        select: { serviceCatalogId: true },
      });
      await reconcileContractServices(tx, customerId, services.map((service) => service.serviceCatalogId), null, true, now);
    });
  }
}

export async function setContractStatus(actor: Actor, id: string, status: string) {
  await requirePermission(actor.userId, actor.role, status === "ACTIVE" ? "contracts.activate" : "contracts.edit");
  const c = await prisma.contract.findFirst({
    where: { id, deletedAt: null },
    include: { items: true, customer: true }
  });
  if (!c) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, c.customerId);
  if (c.status === status) return;
  if (status === "DRAFT" && c.docType === "HOP_DONG" && c.parentContractId) {
    throw new ValidationError("Kỳ tái ký đã kích hoạt không thể đưa về nháp; dùng phụ lục để điều chỉnh.");
  }
  const transitions: Record<string, string[]> = { DRAFT: ["ACTIVE"], ACTIVE: ["DRAFT", "EXPIRED"], EXPIRED: [], TERMINATED: [], RENEWED: [] };
  if (!transitions[c.status ?? "DRAFT"]?.includes(status)) throw new ValidationError("Chuyển trạng thái hợp đồng không hợp lệ.");

  const transition = await prisma.$transaction(async (tx) => {
  await lockCustomerLifecycle(tx, c.customerId);
  const current = await tx.contract.findUnique({ where: { id }, select: { status: true, updatedAt: true } });
  if (current?.status !== c.status || current.updatedAt.getTime() !== c.updatedAt.getTime()) throw new ValidationError("Trạng thái hợp đồng đã thay đổi. Hãy tải lại.");
  if (status === "DRAFT") {
    const [invoice, child] = await Promise.all([
      tx.invoice.findFirst({ where: { contractId: id, deletedAt: null, OR: [{ status: { in: ["DRAFT", "POSTED"] } }, { paidAmount: { gt: 0n } }] }, select: { id: true } }),
      c.docType === "HOP_DONG" ? tx.contract.findFirst({ where: { parentContractId: id, docType: "PHU_LUC", status: "ACTIVE", deletedAt: null }, select: { id: true } }) : null,
    ]);
    if (invoice || child) throw new ValidationError("Cần xử lý hóa đơn hoặc phụ lục đang hiệu lực trước khi đưa hợp đồng về nháp.");
    const now = new Date();
    const impact = await terminationImpact(tx, c.customerId, id, now);
    const serviceIds = impact.services.map((service) => service.id);
    if (serviceIds.length) {
      const task = await tx.task.findFirst({ where: { customerServiceId: { in: serviceIds }, deletedAt: null }, select: { id: true } });
      if (task) throw new ValidationError("Dịch vụ đã có công việc. Cần xử lý bàn giao trước khi đưa hợp đồng về nháp.");
      await tx.customerService.updateMany({ where: { id: { in: serviceIds }, customerId: c.customerId }, data: { status: "PENDING", active: false, statusEffectiveAt: now, statusUpdatedById: actor.userId, statusReason: "Đưa hợp đồng về nháp" } });
    }
  }
  const liveCustomer = status === "ACTIVE" ? await tx.customer.findFirst({ where: { id: c.customerId, deletedAt: null } }) : null;
  if (status === "ACTIVE") {
    const activationReason = contractActivationBlockReason(c);
    if (activationReason) throw new ValidationError(activationReason);
    const catalogIds = c.items.flatMap((item) => item.serviceCatalogId ? [item.serviceCatalogId] : []);
    const annualIds = await validateAnnualServiceItems(tx, c.items);
    if (c.docType === "HOP_DONG" && !c.parentContractId && catalogIds.length) {
      const parallel = await tx.contract.findMany({ where: { id: { not: id }, customerId: c.customerId, status: "ACTIVE", deletedAt: null },
        include: { items: true } });
      const start = documentStart(c) ?? new Date();
      const end = documentEnd(c);
      const overlapping = parallel.filter((doc) => {
        const previousStart = documentStart(doc);
        const previousEnd = documentEnd(doc);
        return (!previousEnd || contractDate(previousEnd) >= contractDate(start)) &&
          (!end || !previousStart || contractDate(previousStart) <= contractDate(end));
      });
      const duplicate = c.items.find((item) => item.serviceCatalogId && overlapping.some((doc) => doc.items.some((other) =>
        other.serviceCatalogId === item.serviceCatalogId && (!annualIds.has(item.serviceCatalogId!) ||
          other.applicablePeriod === item.applicablePeriod))));
      if (duplicate) throw new ValidationError(`Dịch vụ "${duplicate.name}" đã có hợp đồng hiệu lực chồng kỳ.`);
    }
  }
  if (status === "ACTIVE") {
    if (!liveCustomer || liveCustomer.serviceStatus === "DISSOLVED") {
      throw new ValidationError("Không thể kích hoạt hợp đồng của khách hàng đã giải thể hoặc bị xóa.");
    }
    const existingCustomFields = c.customFields && typeof c.customFields === "object" ? (c.customFields as Prisma.JsonObject) : {};
    const customerSnapshot = {
      name: c.customer.name,
      taxCode: c.customer.taxCode,
      address: c.customer.address,
      customerType: c.customer.customerType,
    };
      let inheritedCustomerSnapshot: Prisma.JsonValue | undefined;
      if (c.parentContractId) {
        await tx.$queryRaw`SELECT id FROM contracts WHERE id = ${c.parentContractId} FOR UPDATE`;
        const parent = await tx.contract.findFirst({ where: { id: c.parentContractId, deletedAt: null } });
        if (!parent || parent.docType !== "HOP_DONG" || parent.customerId !== c.customerId) throw new ValidationError("Hợp đồng gốc không hợp lệ.");
        if (c.docType === "PHU_LUC") {
          if (parent.customFields && typeof parent.customFields === "object" && !Array.isArray(parent.customFields)) {
            inheritedCustomerSnapshot = parent.customFields.customerSnapshot;
          }
          const start = documentStart(c);
          const parentStart = documentStart(parent);
          const parentEnd = documentEnd(parent);
          const end = documentEnd(c);
          if (parent.status !== "ACTIVE" || !start || (parentStart && contractDate(start) < contractDate(parentStart)) ||
            (parentEnd && (contractDate(start) > contractDate(parentEnd) || (end && contractDate(end) > contractDate(parentEnd))))) {
            throw new ValidationError("Phụ lục phải nằm trong kỳ của hợp đồng gốc đang hiệu lực.");
          }
          if (!c.accumulateToParent) {
            const siblings = await tx.contract.findMany({ where: { parentContractId: parent.id, docType: "PHU_LUC", status: "ACTIVE", deletedAt: null, accumulateToParent: false } });
            if (siblings.some((d) => documentStart(d) && contractDate(documentStart(d)!) === contractDate(start))) {
              throw new ValidationError("Đã có phụ lục thay thế cùng ngày hiệu lực.");
            }
          }
        } else {
          const start = documentStart(c);
          const end = documentEnd({ ...parent, serviceEndAt: parent.expireAt ? null : parent.serviceEndAt });
          if (!["ACTIVE", "EXPIRED"].includes(parent.status ?? "") || !start || !end || contractDate(start) <= contractDate(end)) {
            throw new ValidationError("Kỳ tái ký phải bắt đầu sau ngày kết thúc hợp đồng gốc.");
          }
          if (contractDate(start) > contractDate(new Date())) throw new ValidationError("Chưa đến ngày hiệu lực kỳ mới; giữ bản nháp để hợp đồng hiện tại tiếp tục vận hành.");
          await tx.contract.update({ where: { id: parent.id }, data: { status: "RENEWED" } });
          await tx.customerServiceContractLink.updateMany({ where: { status: "ACTIVE", OR: [{ contractId: parent.id }, { contract: { parentContractId: parent.id, docType: "PHU_LUC" } }] }, data: { status: "INACTIVE", endDate: end } });
          await tx.auditLog.create({ data: { userId: actor.userId, action: "contract.status", entityType: "Contract", entityId: parent.id, detail: `${parent.status} → RENEWED; successor=${id}` } });
        }
      }
      await tx.contract.update({
        where: { id },
        data: {
          status,
          customFields: {
            ...existingCustomFields,
            customerSnapshot: inheritedCustomerSnapshot ?? existingCustomFields.customerSnapshot ?? customerSnapshot,
          }
        }
      });
  } else {
    await tx.contract.update({ where: { id }, data: { status } });
  }

  if (status === "ACTIVE") {
    let cycle = "THANG";
    if (c.contractType === "VU_VIEC") {
      cycle = "VU_VIEC";
    } else if (c.billingCycle) {
      cycle = c.billingCycle;
    }
    const activeItems = c.items.filter((it) => it.serviceCatalogId);
    for (const item of activeItems) {
      const startsAt = documentStart(c);
      const startsLater = startsAt && contractDate(startsAt) > contractDate(new Date());
      const itemCycle = ({ "Tháng": "THANG", "Quý": "QUY", "Năm": "NAM", "Lần": "VU_VIEC", "Gói": "VU_VIEC", "Niên độ": "VU_VIEC" } as Record<string, string>)[item.unit ?? ""] ?? cycle;
      const cs = await tx.customerService.upsert({
        where: {
          customerId_serviceCatalogId: {
            customerId: c.customerId,
            serviceCatalogId: item.serviceCatalogId!,
          },
        },
        update: {},
        create: {
          customerId: c.customerId,
          serviceCatalogId: item.serviceCatalogId!,
          billingCycle: itemCycle,
          workFrequency: determineWorkFrequency(itemCycle, item.name),
          active: !startsLater,
          status: startsLater ? "PENDING" : "ACTIVE",
          assigneeId: c.customer?.assigneeId || null,
          managerId: c.customer?.managerId || null,
          startDate: c.effectiveAt ?? c.serviceStartAt ?? null,
          endDate: c.expireAt ?? c.serviceEndAt ?? null,
          statusReason: `Khởi tạo & kích hoạt từ hợp đồng ${c.contractCode || id}`,
          statusUpdatedById: actor.userId,
        },
      });

      const existingLink = await tx.customerServiceContractLink.findFirst({
        where: {
          customerServiceId: cs.id,
          contractId: id,
          contractServiceItemId: item.id,
        },
      });

      if (existingLink) {
        await tx.customerServiceContractLink.update({
          where: { id: existingLink.id },
          data: {
            status: "ACTIVE",
            startDate: c.effectiveAt ?? c.serviceStartAt ?? null,
          },
        });
      } else {
        await tx.customerServiceContractLink.create({
          data: {
            customerServiceId: cs.id,
            contractId: id,
            contractServiceItemId: item.id,
            status: "ACTIVE",
            startDate: c.effectiveAt ?? c.serviceStartAt ?? null,
            createdById: actor.userId,
            note: `Liên kết với hợp đồng ${c.contractCode || id}`,
          },
        });
      }
    }

    if (liveCustomer?.serviceStatus === "LEAD" || liveCustomer?.serviceStatus === "REVIEWING") {
      await writeCustomerStatus(tx, liveCustomer, "ACTIVE", actor.userId, { effectiveDate: new Date(), reasonDetail: "Kích hoạt theo hợp đồng " + (c.contractCode ?? id) }, { needsReview: false });
    }

  } else if (status === "EXPIRED" || status === "DRAFT") {
    await tx.customerServiceContractLink.updateMany({
      where: { contractId: id, status: { in: ["ACTIVE", "REPLACED"] } },
      data: { status: "INACTIVE", endDate: new Date() },
    });
  }
  const relatedItems = c.parentContractId ? await tx.contractServiceItem.findMany({
    where: { OR: [{ contractId: c.parentContractId }, { contract: { parentContractId: c.parentContractId } }] },
    select: { serviceCatalogId: true },
  }) : [];
  const catalogIds = [...new Set([...c.items, ...relatedItems].flatMap((item) => item.serviceCatalogId ? [item.serviceCatalogId] : []))];
  const takesEffectNow = !documentStart(c) || contractDate(documentStart(c)!) <= contractDate(new Date());
  if (status !== "DRAFT" && (status !== "ACTIVE" || takesEffectNow)) {
    await reconcileContractServices(tx, c.customerId, catalogIds, actor.userId,
      status === "EXPIRED" || (c.docType === "PHU_LUC" && !c.accumulateToParent) || !!c.parentContractId && c.docType === "HOP_DONG");
  }
  return tx.auditLog.create({ data: { userId: actor.userId, action: "contract.status", entityType: "Contract", entityId: id, detail: `${c.status} → ${status}` } });
  });

  if (status === "ACTIVE" || status === "DRAFT") {
    const label = c.docType === "PHU_LUC" ? "Phụ lục" : "Hợp đồng";
    const change = status === "ACTIVE" ? "đã có hiệu lực" : "đã được đưa về nháp";
    const recipients = [c.customer.assigneeId, c.customer.managerId].filter(
      (uid): uid is string => !!uid && uid !== actor.userId
    );
    for (const uid of [...new Set(recipients)]) {
      if (!await canReceiveContractNotification(uid, c.customerId)) continue;
      await notify(uid, {
        title: `${label} ${change}`,
        body: `${label} ${c.contractCode || id} của khách hàng ${c.customer.name} ${change}.`,
        link: `/contracts/${id}`,
        type: status === "ACTIVE" ? "CONTRACT_SIGNED" : "CONTRACT_DRAFT_PENDING",
        dedupeKey: `contract:${id}:transition:${transition.id}:${uid}`,
      });
    }
  }
}

export async function updateContractNote(actor: Actor, input: ContractNoteInput) {
  await requirePermission(actor.userId, actor.role, "contracts.edit");
  const c = await prisma.contract.findFirst({ where: { id: input.id, deletedAt: null }, select: { customerId: true } });
  if (!c) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, c.customerId);
  return prisma.$transaction(async (tx) => {
    await lockCustomerLifecycle(tx, c.customerId);
    const current = await tx.contract.findFirst({
      where: { id: input.id, deletedAt: null },
      select: { id: true, status: true, note: true },
    });
    if (!current) throw new NotFoundError("Không tìm thấy hợp đồng.");
    if (current.status !== "ACTIVE") throw new ValidationError("Trạng thái hợp đồng đã thay đổi. Vui lòng tải lại hồ sơ.");
    if (current.note !== input.expectedNote) {
      throw new ConflictError("Ghi chú đã được thay đổi bởi thao tác khác. Vui lòng tải lại hồ sơ trước khi sửa tiếp.");
    }
    if (current.note === input.note) return current;
    const updated = await tx.contract.update({
      where: { id: current.id, status: "ACTIVE", deletedAt: null, note: current.note },
      data: { note: input.note },
      select: { id: true, note: true },
    });
    await audit({
      userId: actor.userId, action: "contract.update", entityType: "Contract", entityId: current.id,
      detail: JSON.stringify({ before: { note: current.note }, after: { note: updated.note } }),
    }, tx);
    return updated;
  });
}

export async function listContracts(actor: Actor, filters: { q?: string; status?: string; contractType?: string } = {}) {
  const scopeWhere = await getCustomerScopeWhere({ userId: actor.userId, role: actor.role });
  const where: Prisma.ContractWhereInput = {
    deletedAt: null,
    customer: scopeWhere,
  };
  const q = filters.q?.trim();
  if (q) {
    where.OR = [
      { contractCode: { contains: q, mode: "insensitive" } },
      { customer: { name: { contains: q, mode: "insensitive" } } },
      { customer: { fileCode: { contains: q, mode: "insensitive" } } },
    ];
  }
  if (filters.status) where.status = filters.status;
  if (filters.contractType) where.contractType = filters.contractType;
  return prisma.contract.findMany({
    where,
    select: {
      id: true,
      parentContractId: true,
      createdAt: true,
      contractCode: true,
      contractType: true,
      docType: true,
      refContractNo: true,
      status: true,
      grossFee: true,
      signedAt: true,
      effectiveAt: true,
      expireAt: true,
      serviceStartAt: true,
      serviceEndAt: true,
      terminationDate: true,
      nextReviewDate: true,
      customer: { select: { name: true, fileCode: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getContract(actor: Actor, id: string) {
  const scope = await getCustomerScopeWhere(actor);
  const c = await prisma.contract.findFirst({
    where: { id, deletedAt: null, customer: scope },
    include: {
      items: { orderBy: { order: "asc" } },
      customer: { select: { id: true, name: true, fileCode: true, address: true, taxCode: true, legalRepName: true, legalRepTitle: true, customerType: true, assigneeId: true, managerId: true } },
      attachments: { where: { deletedAt: null }, orderBy: { createdAt: "desc" } },
    },
  });
  if (!c) throw new NotFoundError("Không tìm thấy hợp đồng.");

  const snapshot = c.customFields && typeof c.customFields === "object"
    ? ((c.customFields as Record<string, unknown>).customerSnapshot as Record<string, string | null> | undefined)
    : null;

  if (snapshot) {
    return {
      ...c,
      customer: {
        ...c.customer,
        name: snapshot.name ?? c.customer.name,
        taxCode: snapshot.taxCode ?? c.customer.taxCode,
        address: snapshot.address ?? c.customer.address,
        customerType: snapshot.customerType ?? c.customer.customerType,
      }
    };
  }
  return c;
}

async function prepareContractDoc(actor: Actor, contractId: string) {
  await requirePermission(actor.userId, actor.role, "contracts.docx");
  const c = await prisma.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    include: { items: { orderBy: { order: "asc" } }, customer: true, parent: true },
  });
  if (!c) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, c.customerId);

  const snapshot = c.customFields && typeof c.customFields === "object"
    ? ((c.customFields as Record<string, unknown>).customerSnapshot as Record<string, string | null> | undefined)
    : null;

  const companyProfile = await prisma.companyProfile.findFirst();
  const input: ContractDocxInput = {
    templateKind: c.docType === "PHU_LUC" ? "addendum" : c.contractType === "VU_VIEC" ? "oneoff" : "company",
    accumulateToParent: c.accumulateToParent,
    effectiveAt: documentStart(c),
    expireAt: c.expireAt ?? (c.docType === "PHU_LUC" && c.parent ? documentEnd(c.parent) : null),
    paymentTerms: c.paymentTerms,
    contractNumber: c.contractCode ?? "",
    signedAt: c.signedAt,
    serviceStartAt: c.serviceStartAt ?? documentStart(c),
    serviceEndAt: c.serviceEndAt,
    employeeRange: c.employeeRange,
    hrServiceNames: c.templateKind === "addendum_hr" ? c.items.filter((it) => it.name.trim()).map((it) => it.name.trim()) : undefined,
    partyA: {
      name: snapshot?.name ?? c.customer.name,
      address: snapshot?.address ?? c.customer.address ?? "",
      taxCode: snapshot?.taxCode ?? c.customer.taxCode,
      phone: c.partyAPhone ?? "",
      repGender: c.customerRepGender ?? "Ông",
      repName: c.customerRep ?? c.customer.legalRepName ?? "",
      repTitle: c.customerRepTitle ?? c.customer.legalRepTitle ?? "",
    },
    partyB: {
      name: companyProfile?.name || "ĐƠN VỊ CUNG CẤP DỊCH VỤ",
      taxCode: companyProfile?.taxCode || "",
      address: companyProfile?.address || "",
      branch: companyProfile?.branch || "",
      phone: companyProfile?.phone || "",
      email: companyProfile?.email || "",
      rep: companyProfile?.legalRep || "Đại diện công ty",
      repTitle: companyProfile?.legalRepTitle || "Giám Đốc",
    },

    vatPercent: c.vatPercent ?? 0,
    discountPercent: c.discountPercent ?? 0,
    netFee: c.netFee ?? 0n,
    vatFee: c.vatFee ?? 0n,
    grossFee: c.grossFee ?? 0n,
    amountInWords: c.amountInWords ?? "",
    items: c.items.map((it) => ({
      name: it.name, unit: it.unit ?? "Tháng", period: it.period ?? "", unitPrice: it.unitPrice, amount: it.unitPrice * BigInt(periodQty(it.period)),
      applicablePeriod: it.applicablePeriod, oldUnitPrice: it.oldUnitPrice, oldVatPercent: it.oldVatPercent, newVatPercent: it.newVatPercent,
    })),
    refContractNo: c.refContractNo,
    refContractDate: c.refContractDate,
    addendumContent: c.addendumContent,
  };

  const templateBuffer = await resolveTemplateBuffer(input.templateKind);
  return { c, input, templateBuffer };
}

export async function renderContractDocForDownload(actor: Actor, contractId: string) {
  const { c, input, templateBuffer } = await prepareContractDoc(actor, contractId);
  const code = (c.contractCode || c.id).replace(/[^a-zA-Z0-9._-]/g, "-");
  const customer = (c.customer.fileCode || "").replace(/[^a-zA-Z0-9._-]/g, "-");
  const prefix = c.docType === "PHU_LUC" ? "Phu_Luc" : "Hop_Dong_Dich_Vu";
  return { bytes: renderContractDocxFrom(templateBuffer, input), name: [prefix, customer, code].filter(Boolean).join("_") + ".docx" };
}

export async function generateContractDoc(actor: Actor, contractId: string) {
  const { c, input, templateBuffer } = await prepareContractDoc(actor, contractId);
  const fingerprint = createHash("sha256").update(templateBuffer)
    .update(JSON.stringify(input, (_, value) => typeof value === "bigint" ? value.toString() : value)).digest("hex");
  const prefix = fingerprint + ":";
  return prisma.$transaction(async (tx) => {
    await lockCustomerLifecycle(tx, c.customerId);
    const current = await tx.contract.findUniqueOrThrow({ where: { id: c.id }, select: { status: true, updatedAt: true } });
    if (current.updatedAt.getTime() !== c.updatedAt.getTime()) throw new ValidationError("Hợp đồng vừa thay đổi. Hãy tạo lại bản xem trước.");
    const versions = await tx.auditLog.findMany({
      where: { action: "contract.generateDoc", entityType: "Contract", entityId: c.id, detail: { startsWith: prefix } },
      select: { detail: true },
    });
    const existing = await tx.attachment.findFirst({
      where: { id: { in: versions.flatMap((version) => version.detail ? [version.detail.slice(prefix.length)] : []) }, contractId: c.id, deletedAt: null, manualUpload: false },
    });
    if (existing) return { attachmentId: existing.id, fileName: existing.originalName };

    const buffer = renderContractDocxFrom(templateBuffer, input);
    const safeCode = (c.contractCode || "hop-dong").replace(/[^\p{L}\p{N}._-]+/gu, "-");
    const fileName = safeCode + ".docx";
    const { storageKey } = await saveFile(buffer, fileName);
    const att = await tx.attachment.create({
      data: {
        contractId: c.id, kind: "CONTRACT", originalName: fileName, storageKey,
        contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: buffer.length, uploadedById: actor.userId, manualUpload: false,
      },
    });
    if (current.status === "DRAFT") {
      await tx.attachment.updateMany({
        where: { contractId: c.id, id: { not: att.id }, kind: "CONTRACT", deletedAt: null, manualUpload: false },
        data: { deletedAt: new Date() },
      });
    }
    await tx.auditLog.create({ data: {
      userId: actor.userId, action: "contract.generateDoc", entityType: "Contract", entityId: c.id, detail: prefix + att.id,
    } });
    return { attachmentId: att.id, fileName };
  });
}


export async function listUpcomingReviews(actor: Actor, days = 30) {
  const until = new Date(Date.now() + days * 86_400_000);
  const scopeWhere = await getCustomerScopeWhere({ userId: actor.userId, role: actor.role });
  return prisma.contract.findMany({
    where: {
      deletedAt: null,
      status: "ACTIVE",
      contractType: "DINH_KY",
      docType: "HOP_DONG",
      nextReviewDate: { not: null, lte: until },
      customer: scopeWhere,
    },
    select: {
      id: true,
      contractCode: true,
      nextReviewDate: true,
      customer: { select: { name: true, fileCode: true, assignee: { select: { name: true } } } },
    },
    orderBy: { nextReviewDate: "asc" },
  });
}

const UPLOAD_EXT = new Set(["pdf", "doc", "docx", "png", "jpg", "jpeg"]);

export async function uploadContractFiles(
  actor: Actor,
  contractId: string,
  files: Array<{ buffer: Buffer; name: string; contentType: string | null; size?: number }>
) {
  const c = await prisma.contract.findFirst({
    where: { id: contractId, deletedAt: null },
    select: { id: true, customerId: true, contractCode: true },
  });
  if (!c) throw new NotFoundError("Không tìm thấy hợp đồng.");
  await assertCustomerInScope(actor, c.customerId);

  await requirePermission(actor.userId, actor.role, "contracts.edit");

  const fileItems = files.map((f) => ({
    name: f.name,
    size: f.size ?? f.buffer.length,
  }));
  const validation = validateUploadBatch(fileItems);
  if (!validation.valid) {
    throw new ValidationError(validation.error || "Tệp tin tải lên không hợp lệ.");
  }

  for (const file of files) {
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    if (!UPLOAD_EXT.has(ext)) {
      throw new ValidationError(`Tệp "${file.name}" không hợp lệ. Chỉ nhận file .pdf, .doc, .docx, .png, .jpg, .jpeg`);
    }
  }

  const createdAttachments: Array<{ attachmentId: string; fileName: string }> = [];

  for (const file of files) {
    const { storageKey } = await saveFile(file.buffer, file.name, {
      contentType: file.contentType || undefined,
      folder: "contracts/attachments",
    });

    const att = await prisma.attachment.create({
      data: {
        contractId: c.id,
        kind: "CONTRACT",
        manualUpload: true,
        originalName: file.name,
        storageKey,
        contentType: file.contentType || undefined,
        size: file.buffer.length,
        uploadedById: actor.userId,
      },
    });

    await audit({
      userId: actor.userId,
      action: "contract.uploadDoc",
      entityType: "Contract",
      entityId: c.id,
      detail: file.name,
    });

    createdAttachments.push({ attachmentId: att.id, fileName: file.name });
  }

  return {
    count: createdAttachments.length,
    attachments: createdAttachments,
    attachmentId: createdAttachments[createdAttachments.length - 1]?.attachmentId,
    fileName: createdAttachments[createdAttachments.length - 1]?.fileName,
    latestAttachmentId: createdAttachments[createdAttachments.length - 1]?.attachmentId,
  };
}

export async function uploadContractFile(
  actor: Actor,
  contractId: string,
  file: { buffer: Buffer; name: string; contentType: string | null }
) {
  return uploadContractFiles(actor, contractId, [file]);
}

export async function deleteContractFile(actor: Actor, attachmentId: string, contractId?: string) {
  await requirePermission(actor.userId, actor.role, "contracts.delete");
  const att = await prisma.attachment.findFirst({
    where: { id: attachmentId, deletedAt: null, contractId: contractId ?? { not: null } },
    select: {
      id: true,
      originalName: true,
      manualUpload: true,
      contract: {
        select: { id: true, customerId: true, status: true },
      },
    },
  });
  if (!att?.contract) throw new NotFoundError("Không tìm thấy tài liệu.");
  await assertCustomerInScope(actor, att.contract.customerId);

  if (att.manualUpload && att.contract.status !== "DRAFT") {
    throw new ForbiddenError("Tệp tải lên của hợp đồng đã kích hoạt được giữ lại để đối chiếu.");
  }

  await prisma.attachment.update({
    where: { id: attachmentId },
    data: { deletedAt: new Date() },
  });

  await audit({
    userId: actor.userId,
    action: "contract.deleteDoc",
    entityType: "Contract",
    entityId: att.contract.id,
    detail: att.originalName,
  });
}



