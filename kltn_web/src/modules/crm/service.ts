import { effectiveContractDocuments, documentStart, documentEnd, contractDate } from "@/modules/contract/lifecycle";
import { assertServicesCovered, linkCoveredService, loadServiceContractCoverage, serviceContractCoverage } from "@/modules/contract/service-coverage";
import { z } from "zod";
import "server-only";
import { PipelineStage, CustomerType, OnboardingStatus, DocumentStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { propagateAssignment } from "@/lib/assignment";
import { requirePermission, hasPermissionAsync, getCustomerScopeWhere, canManageCustomerRecord } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { deleteFile, saveFile } from "@/lib/storage";
import { validateUploadBatch } from "@/lib/storage/constants";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";

import { nextFileCode } from "@/lib/customer-code";
import type { Actor } from "@/lib/actor";
import type { CustomerInput, ContactInput } from "./schema";
import { normalizeTaxCode, taxCodeVariants, VIETNAM_TAX_CODE_REGEX } from "@/lib/tax-validator";
import { lockCustomerLifecycle, writeCustomerStatus } from "./status-history";
import { canTransitionCustomerStatus, customerStatusTransitionError, describeCustomerStatusChange, customerToday, type CustomerStatusInput } from "./status-schema";
import { notify } from "@/lib/push";

async function requireEdit(actor: Actor) {
  await requirePermission(actor.userId, actor.role, "crm.edit");
}

export async function assertCustomerInScope(actor: Actor, customerId: string) {
  const scope = await getCustomerScopeWhere({ userId: actor.userId, role: actor.role });
  const c = await prisma.customer.findFirst({
    where: { id: customerId, ...scope },
    select: { id: true },
  });
  if (!c) {
    throw new ForbiddenError("Không tìm thấy khách hàng hoặc bạn không có quyền truy cập trong phạm vi quản lý");
  }
}

export async function assertCanManageCustomer(actor: Actor, customerId: string) {
  await requireEdit(actor);
  await assertCustomerInScope(actor, customerId);

  if (actor.role === "CEO") return;

  const cust = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { managerId: true, assigneeId: true, executorId: true },
  });
  if (!cust) throw new NotFoundError("Không tìm thấy khách hàng");

  const canManage = await canManageCustomerRecord(actor, cust);
  if (!canManage) {
    throw new ForbiddenError("Bạn không có quyền cập nhật khách hàng này (chỉ Quản lý và Chuyên viên phụ trách mới có quyền cập nhật)");
  }
}

export async function createDefaultOnboardingDocuments(tx: Prisma.TransactionClient, customerId: string, customerType: CustomerType) {
  const docs: { name: string; required: boolean }[] = [];
  if (customerType === "DOANH_NGHIEP") {
    docs.push(
      { name: "Giấy phép kinh doanh (GPKD)", required: true },
      { name: "Điều lệ công ty", required: true },
      { name: "CCCD/Hộ chiếu của người đại diện pháp luật", required: true },
      { name: "Token / Chữ ký số điện tử", required: true },
      { name: "Tài khoản trang Thuế điện tử (eTax)", required: true }
    );
  } else if (customerType === "HO_KINH_DOANH") {
    docs.push(
      { name: "Giấy đăng ký hộ kinh doanh", required: true },
      { name: "CCCD/Hộ chiếu của chủ hộ kinh doanh", required: true },
      { name: "Token / Chữ ký số (nếu có)", required: false }
    );
  }

  await tx.customerOnboardingDocument.createMany({
    data: docs.map((d) => ({
      customerId,
      name: d.name,
      required: d.required,
      status: "MISSING",
    })),
  });
}

function matchingTaxIdentifier(codes: string[], excludeId: string | null): Prisma.CustomerWhereInput {
  const values = codes.filter(Boolean).flatMap(taxCodeVariants);
  return { deletedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}), OR: [
    { taxCode: { in: values } },
    { customerType: "HO_KINH_DOANH", identityCard: { in: values } },
  ] };
}

export async function checkCustomerTaxCodeDuplicate(actor: Actor, code: string, excludeId: string | null) {
  await requirePermission(actor.userId, actor.role, excludeId ? "crm.edit" : "crm.create");
  if (excludeId) await assertCanManageCustomer(actor, excludeId);
  if (!VIETNAM_TAX_CODE_REGEX.test(code)) return { duplicate: false, customer: null };
  const where = matchingTaxIdentifier([code], excludeId);
  const scope = await getCustomerScopeWhere(actor);
  const customer = await hasPermissionAsync(actor.userId, actor.role, "crm.view")
    ? await prisma.customer.findFirst({ where: { AND: [where, scope] }, select: { id: true, name: true, fileCode: true } })
    : null;
  return { duplicate: Boolean(customer || await prisma.customer.findFirst({ where, select: { id: true } })), customer };
}

type CustomerTaxIdentity = Pick<CustomerInput, "identityCard" | "customerType"> & { taxCode: string | null };

function customerTaxIdentifiers(input: CustomerTaxIdentity) {
  return [input.taxCode, input.customerType === "HO_KINH_DOANH" ? input.identityCard : null]
    .filter((value): value is string => Boolean(value?.trim())).map(normalizeTaxCode);
}

async function assertUniqueTaxIdentifier(tx: Prisma.TransactionClient, input: CustomerTaxIdentity, id: string | null) {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(813001)) AS lock`;
  const previous = id ? await tx.customer.findUnique({
    where: { id }, select: { taxCode: true, identityCard: true, customerType: true },
  }) : null;
  const existing = new Set(previous ? customerTaxIdentifiers(previous) : []);
  const codes = customerTaxIdentifiers(input).filter((code) => !existing.has(code));
  if (!codes.length) return;
  if (await tx.customer.findFirst({ where: matchingTaxIdentifier(codes, id), select: { id: true } })) {
    throw new ValidationError("Mã số thuế hoặc số định danh đã thuộc hồ sơ khách hàng khác.");
  }
}

export async function saveCustomer(actor: Actor, id: string | null, input: CustomerInput) {
  await requirePermission(actor.userId, actor.role, id ? "crm.edit" : "crm.create");
  const data = {
    customerType: input.customerType,
    referenceCode: input.referenceCode,
    identityCard: input.identityCard,
    taxCode: input.taxCode || null,
    name: input.name,
    fileCode: input.fileCode,
    address: input.address,
    businessField: input.businessField,
    charterCapital: input.charterCapital,
    establishedAt: input.establishedAt,
    legalRepName: input.legalRepName,
    legalRepTitle: input.legalRepTitle,
    legalRepBirthday: input.legalRepBirthday,
    pipelineStage: input.pipelineStage as PipelineStage | null | undefined,
    assigneeId: input.assigneeId,
    managerId: input.managerId,
    serviceStartAt: input.serviceStartDate ?? input.serviceStartAt ?? null,
    executorId: input.executorId ?? null,
    scaleNote: input.scaleNote,
    needsReview: input.needsReview ?? false,
    reviewNote: input.reviewNote ?? null,
    customFields: input.customFields ? JSON.parse(input.customFields) : undefined,

    // Tax profile fields
    taxAgent: input.taxAgent,
    vatMethod: input.vatMethod,
    taxPeriod: input.taxPeriod,
    serviceStartDate: input.serviceStartDate ?? input.serviceStartAt ?? null,
    firstTaxPeriod: input.firstTaxPeriod,
    accountingSoft: input.accountingSoft,
    invoiceSoft: input.invoiceSoft,
    estimatedDocuments: input.estimatedDocuments,
    employeeCount: input.employeeCount,
    hasPayrollBhxh: input.hasPayrollBhxh,
    priorAccountingStatus: input.priorAccountingStatus,
    priorTaxObligation: input.priorTaxObligation,
    onboardingStatus: (input.onboardingStatus as OnboardingStatus | null) ?? undefined,
  };
  let customerId = id;
  if (id) {
    await assertCanManageCustomer(actor, id);
    const old = await prisma.customer.findUnique({
      where: { id },
      select: { managerId: true, assigneeId: true, executorId: true, customerType: true },
    });
    if (!old) throw new NotFoundError("Không tìm thấy khách hàng");

    if (old.managerId !== (data.managerId ?? null) || old.assigneeId !== (data.assigneeId ?? null) || old.executorId !== data.executorId) {
      await requirePermission(actor.userId, actor.role, "crm.assign");
    }
    if (old.customerType !== input.customerType) {
      const activeContract = await prisma.contract.findFirst({
        where: {
          customerId: id,
          status: "ACTIVE",
          deletedAt: null,
        },
        select: { id: true },
      });
      if (activeContract) {
        throw new ValidationError("Không thể thay đổi loại khách hàng vì đang có hợp đồng hoạt động (ACTIVE).");
      }
    }

    await prisma.$transaction(async (tx) => {
      await assertUniqueTaxIdentifier(tx, input, id);
      await tx.customer.update({ where: { id }, data });
    });
    if (old) {
      const previousRecipients = new Set([old.assigneeId, old.managerId]);
      for (const uid of new Set([input.assigneeId, input.managerId])) {
        if (!uid || uid === actor.userId || previousRecipients.has(uid)) continue;
        await notify(uid, { title: "Bạn được phân công phụ trách khách hàng", body: input.name, link: `/customers/${id}`, type: "CRM_CUSTOMER_ASSIGNED" });
      }
      await propagateAssignment(
        { customerId: id },
        { managerId: old.managerId, assigneeId: old.assigneeId, executorId: old.executorId },
        { managerId: input.managerId, assigneeId: input.assigneeId, executorId: input.executorId },
      );
    }
  } else {
    const c = await prisma.$transaction(async (tx) => {
      await assertUniqueTaxIdentifier(tx, input, null);
      const fileCode = input.fileCode ?? (await nextFileCode(tx));
      const customer = await tx.customer.create({
        data: { ...data, serviceStatus: "LEAD", fileCode, serviceYear: new Date().getFullYear() },
      });
      await createDefaultOnboardingDocuments(tx, customer.id, input.customerType);
      return customer;
    });
    customerId = c.id;
    if (input.contactName || input.contactPhone || input.contactEmail) {
      await prisma.contact.create({
        data: { customerId, name: input.contactName, phone: input.contactPhone, email: input.contactEmail, isPrimary: true },
      });
    }

    const targets = [input.assigneeId, input.managerId, input.executorId].filter(
      (uid): uid is string => !!uid && uid !== actor.userId
    );
    for (const uid of [...new Set(targets)]) {
      await notify(uid, {
        title: "Khách hàng mới được khởi tạo & phân công",
        body: `Doanh nghiệp: ${input.name} · Mã thuế: ${input.taxCode}`,
        link: `/customers/${customerId}`,
        type: "CRM_CUSTOMER_ASSIGNED",
        excludeActorId: actor.userId,
        dedupeKey: `customer:${customerId}:assigned:${uid}`,
      });
    }
  }
  await audit({
    userId: actor.userId,
    action: id ? "customer.update" : "customer.create",
    entityType: "Customer",
    entityId: customerId,
    detail: data.name,
  });
  return customerId!;
}

export function requiresRecurringTaxProfile(services: Array<{
  billingCycle?: string | null;
  serviceCatalog?: {
    serviceType?: string | null;
    taxPeriodType?: string | null;
    category?: string | null;
  } | null;
}>): boolean {
  if (!services || services.length === 0) {
    return false;
  }

  return services.some((s) => {
    const catalog = s.serviceCatalog;
    if (!catalog) return false;

    // Dịch vụ vụ việc / One-off / billingCycle VU_VIEC / taxPeriodType NONE -> Không phải kê khai thuế định kỳ
    if (catalog.serviceType === "ONE_OFF" || catalog.taxPeriodType === "NONE" || s.billingCycle === "VU_VIEC") {
      return false;
    }

    // Dịch vụ có chu kỳ kê khai thuế định kỳ (Tháng, Quý, Linh hoạt)
    if (["MONTHLY", "QUARTERLY", "FLEXIBLE"].includes(catalog.taxPeriodType || "")) {
      return true;
    }

    // Dịch vụ kế toán thuế định kỳ
    if (catalog.category === "KE_TOAN_THUE" && catalog.serviceType === "RECURRING") {
      return true;
    }

    return false;
  });
}

export async function setServiceStatus(actor: Actor, id: string, input: CustomerStatusInput, files: Array<{ buffer: Buffer; name: string; size: number; contentType: string | null }> = []) {
  const { status } = input;
  if (input.effectiveDate > customerToday()) throw new ValidationError("Ngày hiệu lực không được sau hôm nay.");
  await assertCanManageCustomer(actor, id);
  const customer = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    include: {
      contracts: {
        where: { deletedAt: null },
        include: {
          items: {
            include: { serviceCatalog: true },
          },
        },
      },
      recurringServices: {
        include: { serviceCatalog: true },
      },
    },
  });
  if (!customer) throw new NotFoundError("Không tìm thấy khách hàng");

  const restarting = status === "ACTIVE" && ["PAUSED", "CHURNED"].includes(customer.serviceStatus);
  if (!canTransitionCustomerStatus(customer.serviceStatus, status)) {
    throw new ValidationError(customerStatusTransitionError(customer.serviceStatus, status));
  }

  if (status === "ACTIVE") {
    const allServices = [
      ...(customer.recurringServices || []),
      ...(customer.contracts?.flatMap((ct) => ct.items) || []),
    ];
    const isTaxFilingRequired = requiresRecurringTaxProfile(allServices);

    const missingFields: string[] = [];
    if (customer.customerType === "DOANH_NGHIEP" && !customer.taxCode?.trim()) missingFields.push("Mã số thuế");
    if (!customer.serviceStartDate && !customer.serviceStartAt) missingFields.push("Ngày tiếp nhận");

    if (isTaxFilingRequired) {
      if (!customer.taxPeriod?.trim()) missingFields.push("Kỳ kê khai thuế");
      if (!customer.firstTaxPeriod?.trim()) missingFields.push("Kỳ đầu tiên cần xử lý");
    }

    if (missingFields.length > 0) {
      throw new ValidationError(
        `Không thể chuyển sang trạng thái Hoạt động do thiếu thông tin bắt buộc: ${missingFields.join(", ")}`
      );
    }
  }

  const effectiveDate = new Date(input.effectiveDate + "T00:00:00Z");
  const stopping = status === "CHURNED" || status === "DISSOLVED";
  const ids = [...new Set(input.contractIds)];
  if (ids.length) await requirePermission(actor.userId, actor.role, "contracts.terminate");

  const uploaded: Array<(typeof files)[number] & { storageKey: string }> = [];
  try {
    for (const file of files) {
      const { storageKey } = await saveFile(file.buffer, file.name, {
        folder: "customers/attachments", contentType: file.contentType ?? undefined,
      });
      uploaded.push({ ...file, storageKey });
    }
    await prisma.$transaction(async (tx) => {
      await lockCustomerLifecycle(tx, id);
      const activeContracts = await tx.contract.findMany({
        where: { customerId: id, status: "ACTIVE", deletedAt: null },
        select: { id: true, docType: true, contractType: true, effectiveAt: true, expireAt: true },
      });
      if (restarting) {
        const endOfDay = new Date(effectiveDate.getTime() + 86_400_000);
        const validIds = activeContracts.filter((contract) => contract.docType === "HOP_DONG" &&
          (!contract.effectiveAt || contract.effectiveAt < endOfDay) &&
          (!contract.expireAt || contract.expireAt >= effectiveDate)).map((contract) => contract.id);
        if (!validIds.length) throw new ValidationError("Cần hợp đồng đang có hiệu lực vào ngày tái kích hoạt.");
        if (customer.serviceStatus === "CHURNED" && !(await tx.auditLog.findFirst({
          where: { action: "contract.status", entityType: "Contract", entityId: { in: validIds },
            detail: { endsWith: " → ACTIVE" }, createdAt: { gt: customer.statusChangedAt ?? customer.updatedAt } },
          select: { id: true },
        }))) throw new ValidationError("Cần kích hoạt hợp đồng mới hoặc hợp đồng tái ký sau khi ngưng dịch vụ.");
      }
      if (ids.some((contractId) => !activeContracts.some((contract) => contract.id === contractId)) ||
        (stopping && activeContracts.some((contract) => !ids.includes(contract.id) &&
          (status === "DISSOLVED" || contract.contractType !== "VU_VIEC"))) ||
        (!stopping && ids.length)) {
        throw new ValidationError("Danh sách hợp đồng cần thanh lý chưa hợp lệ. Hãy tải lại hồ sơ và kiểm tra.");
      }
      const attachmentIds = [...new Set(input.attachmentIds)];
      if (attachmentIds.length && await tx.attachment.count({
        where: { id: { in: attachmentIds }, customerId: id, kind: "DOCUMENT", deletedAt: null },
      }) !== attachmentIds.length) throw new ValidationError("Tài liệu đính kèm không thuộc hồ sơ này.");

      for (const file of uploaded) {
        const attachment = await tx.attachment.create({ data: {
          customerId: id, kind: "DOCUMENT", originalName: file.name, size: file.size,
          contentType: file.contentType, storageKey: file.storageKey, uploadedById: actor.userId,
        } });
        attachmentIds.push(attachment.id);
      }

      await writeCustomerStatus(tx, customer, status, actor.userId, {
        effectiveDate, reasonDetail: describeCustomerStatusChange(input), reasonCategory: input.reasonCategory,
        dissolutionRef: input.dissolutionRef, handoverChecklist: input.handoverChecklist, attachmentIds,
        pausedUntil: status === "PAUSED" ? new Date(input.pausedUntil! + "T00:00:00Z") : null,
        pauseReminderAt: status === "PAUSED" ? new Date(input.pauseReminderAt! + "T00:00:00Z") : null,
      }, status === "ACTIVE" ? { onboardingStatus: "ACTIVE" } : {});

      if (ids.length) {
        const closed = await tx.contract.updateMany({
          where: { id: { in: ids }, customerId: id, deletedAt: null, status: "ACTIVE" },
          data: { status: "TERMINATED", terminationDate: effectiveDate },
        });
        if (closed.count !== ids.length) throw new ValidationError("Hợp đồng đã thay đổi. Hãy tải lại hồ sơ.");
        await tx.customerServiceContractLink.updateMany({
          where: { contractId: { in: ids }, status: "ACTIVE" },
          data: { status: "INACTIVE", endDate: effectiveDate },
        });
        await tx.auditLog.createMany({ data: ids.map((contractId) => ({
          userId: actor.userId, action: "contract.terminate", entityType: "Contract", entityId: contractId,
          detail: input.contractReason,
        })) });
      }
    });
  } catch (error) {
    await Promise.allSettled(uploaded.map((file) => deleteFile(file.storageKey)));
    throw error;
  }

  await Promise.all([...new Set([customer.managerId, customer.assigneeId])].flatMap((recipient) =>
    recipient && recipient !== actor.userId ? [notify(recipient, {
      title: "Cập nhật trạng thái khách hàng",
      body: customer.name + " vừa được cập nhật trạng thái dịch vụ.",
      link: "/customers/" + id, type: "CUSTOMER_STATUS_CHANGED",
    })] : []));
}

export async function setPipelineStage(actor: Actor, id: string, stage: PipelineStage) {
  await requireEdit(actor);
  await assertCustomerInScope(actor, id);
  await prisma.customer.update({ where: { id }, data: { pipelineStage: stage } });
  await audit({ userId: actor.userId, action: "customer.pipeline", entityType: "Customer", entityId: id, detail: stage });
}

export async function addContact(actor: Actor, customerId: string, input: ContactInput) {
  await assertCanManageCustomer(actor, customerId);
  if (input.isPrimary) {
    await prisma.contact.updateMany({ where: { customerId, deletedAt: null }, data: { isPrimary: false } });
  }
  await prisma.contact.create({ data: { customerId, name: input.name, title: input.title, phone: input.phone, email: input.email, note: input.note, isPrimary: input.isPrimary } });
  await audit({ userId: actor.userId, action: "contact.add", entityType: "Customer", entityId: customerId, detail: input.name ?? "" });
}

export async function removeContact(actor: Actor, customerId: string, id: string) {
  await assertCanManageCustomer(actor, customerId);
  await prisma.contact.updateMany({ where: { id, customerId, deletedAt: null }, data: { deletedAt: new Date() } });
  await audit({ userId: actor.userId, action: "contact.remove", entityType: "Customer", entityId: customerId, detail: id });
}

export async function uploadAttachments(
  actor: Actor,
  customerId: string,
  files: Array<{ buffer: Buffer; name: string; contentType: string | null; size: number }>,
) {
  await assertCanManageCustomer(actor, customerId);

  const validation = validateUploadBatch(files);
  if (!validation.valid) {
    throw new ValidationError(validation.error);
  }

  for (const file of files) {
    const { storageKey } = await saveFile(file.buffer, file.name, {
      contentType: file.contentType || undefined,
      folder: "customers/attachments",
    });
    await prisma.attachment.create({
      data: {
        customerId,
        kind: "DOCUMENT",
        originalName: file.name,
        storageKey,
        contentType: file.contentType,
        size: file.size,
        uploadedById: actor.userId,
      },
    });
    await audit({
      userId: actor.userId,
      action: "attachment.upload",
      entityType: "Customer",
      entityId: customerId,
      detail: file.name,
    });
  }
}

export async function uploadAttachment(
  actor: Actor,
  customerId: string,
  file: { buffer: Buffer; name: string; contentType: string | null; size: number },
) {
  return uploadAttachments(actor, customerId, [file]);
}


export async function changeOnboardingStatus(
  actor: Actor,
  customerId: string,
  toStatus: OnboardingStatus,
  reason?: string,
) {
  if (toStatus === "ACTIVE") await requirePermission(actor.userId, actor.role, "crm.onboarding.verify");
  await requireEdit(actor);
  await assertCustomerInScope(actor, customerId);
  const c = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      name: true,
      customerType: true,
      onboardingStatus: true, assigneeId: true, managerId: true,
      taxCode: true,
      taxAgent: true,
      vatMethod: true,
      taxPeriod: true,
      serviceStartDate: true,
      serviceStartAt: true,
      firstTaxPeriod: true,
      recurringServices: {
        include: { serviceCatalog: true },
      },
      contracts: {
        where: { deletedAt: null },
        include: {
          items: {
            include: { serviceCatalog: true },
          },
        },
      },
    },
  });
  if (!c) throw new NotFoundError("Không tìm thấy khách hàng");

  const fromStatus = c.onboardingStatus;
  if (fromStatus === toStatus) return;

  // Nếu chuyển sang trạng thái hoạt động (ACTIVE)
  if (toStatus === "ACTIVE") {
    const allServices = [
      ...(c.recurringServices || []),
      ...(c.contracts?.flatMap((ct) => ct.items) || []),
    ];
    const isTaxFilingRequired = requiresRecurringTaxProfile(allServices);

    // 1. Kiểm tra các trường thông tin thuế/kế toán bắt buộc
    const missingFields: string[] = [];
    if (c.customerType === "DOANH_NGHIEP" && !c.taxCode?.trim()) missingFields.push("Mã số thuế");
    if (!c.serviceStartDate && !c.serviceStartAt) missingFields.push("Ngày tiếp nhận");

    if (isTaxFilingRequired) {
      if (!c.taxPeriod?.trim()) missingFields.push("Kỳ kê khai thuế");
      if (!c.firstTaxPeriod?.trim()) missingFields.push("Kỳ đầu tiên cần xử lý");
    }

    if (missingFields.length > 0) {
      throw new ValidationError(
        `Không thể chuyển sang trạng thái Hoạt động do thiếu thông tin bắt buộc: ${missingFields.join(", ")}`
      );
    }

    // 2. Kiểm tra bộ hồ sơ bắt buộc đã hoàn thành chưa
    const missingDocsCount = await prisma.customerOnboardingDocument.count({
      where: {
        customerId,
        required: true,
        status: { not: "VERIFIED" },
      },
    });
    if (missingDocsCount > 0) {
      throw new ValidationError(
        "Không thể chuyển sang trạng thái Hoạt động do chưa hoàn thành tất cả các hồ sơ bắt buộc."
      );
    }
  }

  // Cập nhật trạng thái và lưu lịch sử
  await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id: customerId, onboardingStatus: fromStatus },
      data: { onboardingStatus: toStatus },
    });

    await tx.onboardingHistory.create({
      data: {
        customerId,
        fromStatus,
        toStatus,
        reason: reason ?? null,
        changedById: actor.userId,
      },
    });
  });

  await audit({
    userId: actor.userId,
    action: "customer.onboarding.status",
    entityType: "Customer",
    entityId: customerId,
    detail: `Chuyển ${fromStatus} -> ${toStatus} (${reason ?? "Không lý do"})`,
  });
  const recipients = toStatus === "CHECKING" ? [c.managerId] : toStatus === "PAUSED" ? [c.assigneeId] : [];
  for (const uid of new Set(recipients)) {
    if (!uid || uid === actor.userId) continue;
    await notify(uid, { title: toStatus === "CHECKING" ? "Hồ sơ khách hàng chờ xác minh" : "Hồ sơ khách hàng tạm dừng", body: c.name, link: `/customers/${customerId}`, type: "CRM_ONBOARDING_STATUS" });
  }
}

export async function addOnboardingDocument(
  actor: Actor,
  customerId: string,
  name: string,
  required: boolean,
) {
  await requireEdit(actor);
  const doc = await prisma.customerOnboardingDocument.create({
    data: {
      customerId,
      name,
      required,
      status: "MISSING",
    },
  });
  await audit({
    userId: actor.userId,
    action: "customer.onboarding.doc.add",
    entityType: "Customer",
    entityId: customerId,
    detail: name,
  });
  return doc;
}

export async function updateOnboardingDocumentStatus(
  actor: Actor,
  documentId: string,
  status: DocumentStatus,
  note?: string,
) {
  await requireEdit(actor);
  if (status === "VERIFIED") await requirePermission(actor.userId, actor.role, "crm.onboarding.verify");
  const doc = await prisma.customerOnboardingDocument.findUnique({
    where: { id: documentId },
    select: { customerId: true, name: true },
  });
  if (!doc) throw new NotFoundError("Không tìm thấy tài liệu hồ sơ");
  await assertCustomerInScope(actor, doc.customerId);

  await prisma.customerOnboardingDocument.update({
    where: { id: documentId },
    data: {
      status,
      note: note ?? null,
      verifiedAt: status === "VERIFIED" ? new Date() : null,
      verifiedById: status === "VERIFIED" ? actor.userId : null,
    },
  });

  await audit({
    userId: actor.userId,
    action: "customer.onboarding.doc.status",
    entityType: "Customer",
    entityId: doc.customerId,
    detail: `Tài liệu: ${doc.name} -> ${status}`,
  });
}

export async function deleteOnboardingDocument(actor: Actor, documentId: string) {
  await requireEdit(actor);
  const doc = await prisma.customerOnboardingDocument.findUnique({
    where: { id: documentId },
    select: { customerId: true, name: true },
  });
  if (!doc) throw new NotFoundError("Không tìm thấy tài liệu hồ sơ");
  await assertCustomerInScope(actor, doc.customerId);

  await prisma.customerOnboardingDocument.delete({
    where: { id: documentId },
  });

  await audit({
    userId: actor.userId,
    action: "customer.onboarding.doc.delete",
    entityType: "Customer",
    entityId: doc.customerId,
    detail: doc.name,
  });
}

export async function getCustomerServicesWithContracts(actor: Actor, customerId: string) {
  await assertCustomerInScope(actor, customerId);
  const services = await prisma.customerService.findMany({
    where: { customerId },
    include: {
      serviceCatalog: {
        include: {
          taskCategory: {
            select: { id: true, name: true, code: true },
          },
        },
      },
      contractLinks: {
        where: { contract: { deletedAt: null } },
        include: {
          contract: {
            select: { id: true, contractCode: true, status: true, effectiveAt: true, expireAt: true },
          },
          contractServiceItem: {
            select: { id: true, name: true, unitPrice: true, serviceCatalogId: true },
          },
        },
        orderBy: { createdAt: "desc" },
      },
      assignee: { select: { id: true, name: true } },
      manager: { select: { id: true, name: true } },
      statusUpdatedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const drafts = await prisma.contractServiceItem.findMany({
    where: { serviceCatalogId: { in: services.map((service) => service.serviceCatalogId) },
      contract: { customerId, deletedAt: null, status: "DRAFT" } },
    select: { id: true, name: true, unitPrice: true, serviceCatalogId: true,
      contract: { select: { id: true, contractCode: true, status: true, effectiveAt: true, expireAt: true } } },
    orderBy: { contract: { createdAt: "desc" } },
  });
  const coverage = await loadServiceContractCoverage(prisma, customerId);
  return services.map((service) => {
    const covered = coverage.items.find((entry) => entry.serviceCatalogId === service.serviceCatalogId);
    const currentLink = covered ? {
      id: covered.item.id, status: "ACTIVE",
      contract: { id: covered.contract.id, contractCode: covered.contract.contractCode, status: covered.contract.status,
        effectiveAt: covered.contract.effectiveAt, expireAt: covered.contract.expireAt },
      contractServiceItem: { id: covered.item.id, name: covered.item.name, unitPrice: covered.item.unitPrice, serviceCatalogId: covered.item.serviceCatalogId },
    } : null;
    const links = service.contractLinks.filter((link) =>
      link.contractServiceItem?.serviceCatalogId === service.serviceCatalogId)
      .sort((a, b) => Number(b.contractId === covered?.contract.id) - Number(a.contractId === covered?.contract.id));
    const draft = drafts.find((item) => item.serviceCatalogId === service.serviceCatalogId);
    return {
      ...service,
      activationBlockedReason: covered ? null : "Dịch vụ chưa nằm trong hợp đồng/phụ lục đang có hiệu lực.",
      contractLinks: currentLink ? [currentLink, ...links.filter((link) => link.contractServiceItemId !== currentLink.contractServiceItem.id)]
        : draft
        ? [{ id: draft.id, status: "DRAFT", contract: draft.contract, contractServiceItem: draft }, ...links]
        : links,
    };
  });
}

export async function updateCustomerServiceStatus(
  actor: Actor,
  customerServiceId: string,
  status: "PENDING" | "ACTIVE" | "PAUSED" | "ENDED",
  reason?: string,
  effectiveAt?: Date | string,
) {
  await requirePermission(actor.userId, actor.role, "services.sync");
  await requireEdit(actor);
  const input = z.object({
    customerServiceId: z.string().min(1), status: z.enum(["PENDING", "ACTIVE", "PAUSED", "ENDED"]),
    reason: z.string().trim().max(2000).optional(), effectiveAt: z.coerce.date().optional(),
  }).parse({ customerServiceId, status, reason, effectiveAt });
  const cs = await prisma.customerService.findUnique({
    where: { id: customerServiceId },
    include: { customer: true, serviceCatalog: true },
  });
  if (!cs) throw new NotFoundError("Không tìm thấy dịch vụ của khách hàng");

  await assertCustomerInScope(actor, cs.customerId);
  const effectiveDate = input.effectiveAt ?? new Date();
  const isActive = status === "ACTIVE";

  await prisma.$transaction(async (tx) => {
    await lockCustomerLifecycle(tx, cs.customerId);
    const live = await tx.customerService.findUnique({ where: { id: customerServiceId }, include: { customer: true } });
    if (!live || live.customer.deletedAt) throw new NotFoundError("Không tìm thấy dịch vụ của khách hàng");
    if (isActive) {
      if (["PAUSED", "CHURNED", "DISSOLVED"].includes(live.customer.serviceStatus)) {
        throw new ValidationError("Cần tái kích hoạt hồ sơ khách hàng trước khi kích hoạt dịch vụ.");
      }
      const now = new Date();
      if (contractDate(effectiveDate) > contractDate(now)) throw new ValidationError("Chưa đến ngày kích hoạt dịch vụ.");
      if (live.startDate && contractDate(live.startDate) > contractDate(now) || live.endDate && contractDate(live.endDate) < contractDate(now)) {
        throw new ValidationError("Dịch vụ đang ngoài thời gian cung ứng. Hãy kiểm tra ngày bắt đầu/kết thúc.");
      }
      const services = [{ serviceCatalogId: live.serviceCatalogId, name: cs.serviceCatalog.name }];
      const coverage = await loadServiceContractCoverage(tx, live.customerId, now);
      assertServicesCovered(coverage, services);
      assertServicesCovered(await loadServiceContractCoverage(tx, live.customerId, effectiveDate), services);
      await linkCoveredService(tx, live, coverage, actor.userId);
    }
    await tx.customerService.update({
      where: { id: customerServiceId },
      data: {
        status,
        active: isActive,
        statusReason: reason ?? null,
        statusEffectiveAt: effectiveDate,
        statusUpdatedById: actor.userId,
      },
    });

    if (status === "ENDED" || status === "PAUSED") {
      await tx.customerServiceContractLink.updateMany({
        where: { customerServiceId, status: "ACTIVE" },
        data: {
          status: status === "ENDED" ? "INACTIVE" : "ACTIVE",
          endDate: status === "ENDED" ? effectiveDate : null,
        },
      });
    }

    await audit({
      userId: actor.userId,
      action: "customer_service.status",
      entityType: "CustomerService",
      entityId: customerServiceId,
      detail: `${cs.serviceCatalog.name} (${cs.serviceCatalog.code}): ${live.status} → ${status}. Lý do: ${reason || "Không ghi"}. Ngày HL: ${effectiveDate.toISOString().slice(0, 10)}`,
    }, tx);
  });

  return true;
}

export async function activateCustomerAndServices(
  actor: Actor,
  customerId: string,
  serviceIds: string[],
  taxData?: {
    taxCode?: string | null;
    taxAgent?: string | null;
    vatMethod?: string | null;
    taxPeriod?: string | null;
    firstTaxPeriod?: string | null;
    serviceStartDate?: Date | string | null;
  }
) {
  await requirePermission(actor.userId, actor.role, "crm.onboarding.verify");
  await requirePermission(actor.userId, actor.role, "services.sync");
  await assertCustomerInScope(actor, customerId);
  await requireEdit(actor);
  z.object({ customerId: z.string().min(1), serviceIds: z.array(z.string().min(1)).min(1).max(200),
    taxData: z.object({ taxCode: z.string().nullable().optional(), taxAgent: z.string().nullable().optional(),
      vatMethod: z.string().nullable().optional(), taxPeriod: z.string().nullable().optional(), firstTaxPeriod: z.string().nullable().optional(),
      serviceStartDate: z.coerce.date().nullable().optional() }).optional(),
  }).parse({ customerId, serviceIds, taxData });
  const c = await prisma.customer.findUnique({
    where: { id: customerId },
  });
  if (!c) throw new NotFoundError("Không tìm thấy khách hàng");

  if (c.serviceStatus === "PAUSED" || c.serviceStatus === "CHURNED" || c.serviceStatus === "DISSOLVED") {
    throw new ValidationError("Sử dụng luồng tái kích hoạt trên hồ sơ khách hàng.");
  }

  const updateData: Prisma.CustomerUncheckedUpdateManyInput = {
    onboardingStatus: "ACTIVE",
  };

  if (taxData) {
    if (taxData.taxCode !== undefined) {
      const code = normalizeTaxCode(taxData.taxCode ?? "");
      if (code && (!VIETNAM_TAX_CODE_REGEX.test(code) || (c.customerType === "DOANH_NGHIEP" && code.length === 12))) {
        throw new ValidationError("Mã số thuế hoặc số định danh sai định dạng.");
      }
      if (c.customerType === "HO_KINH_DOANH" && code.length === 12) {
        updateData.identityCard = code;
      } else {
        updateData.taxCode = code || null;
      }
    }
    if (taxData.taxAgent !== undefined) updateData.taxAgent = taxData.taxAgent;
    if (taxData.vatMethod !== undefined) updateData.vatMethod = taxData.vatMethod;
    if (taxData.taxPeriod !== undefined) updateData.taxPeriod = taxData.taxPeriod;
    if (taxData.firstTaxPeriod !== undefined) updateData.firstTaxPeriod = taxData.firstTaxPeriod;
    if (taxData.serviceStartDate !== undefined) {
      updateData.serviceStartDate = taxData.serviceStartDate ? new Date(taxData.serviceStartDate) : null;
    }
  }

  await prisma.$transaction(async (tx) => {
    await lockCustomerLifecycle(tx, customerId);
    const live = await tx.customer.findFirst({ where: { id: customerId, deletedAt: null } });
    if (!live || live.updatedAt.getTime() !== c.updatedAt.getTime()) throw new ValidationError("Hồ sơ đã thay đổi. Hãy tải lại trước khi kích hoạt.");
    const services = await tx.customerService.findMany({
      where: { id: { in: serviceIds }, customerId }, include: { serviceCatalog: true },
    });
    if (services.length !== new Set(serviceIds).size) throw new ValidationError("Danh sách dịch vụ không thuộc đúng khách hàng.");
    const today = contractDate(new Date());
    if (services.some((service) => service.startDate && contractDate(service.startDate) > today || service.endDate && contractDate(service.endDate) < today)) {
      throw new ValidationError("Có dịch vụ đang ngoài thời gian cung ứng. Hãy kiểm tra ngày bắt đầu/kết thúc.");
    }
    const coverage = await loadServiceContractCoverage(tx, customerId);
    assertServicesCovered(coverage, services.map((service) => ({ ...service, name: service.serviceCatalog.name })));
    for (const service of services) await linkCoveredService(tx, service, coverage, actor.userId);
    if (taxData?.taxCode !== undefined) {
      await assertUniqueTaxIdentifier(tx, {
        customerType: c.customerType,
        taxCode: (updateData.taxCode === undefined ? c.taxCode : updateData.taxCode as string | null) ?? "",
        identityCard: (updateData.identityCard as string | undefined) ?? c.identityCard,
      }, customerId);
    }
    if (c.serviceStatus === "ACTIVE") {
      const updated = await tx.customer.updateMany({ where: { id: customerId, serviceStatus: "ACTIVE" }, data: updateData });
      if (!updated.count) throw new ValidationError("Trạng thái đã thay đổi. Hãy tải lại hồ sơ.");
    } else {
      await writeCustomerStatus(tx, c, "ACTIVE", actor.userId, { effectiveDate: new Date(), reasonDetail: "Kích hoạt hồ sơ và dịch vụ" }, updateData);
    }

    if (serviceIds.length > 0) {
      await tx.customerService.updateMany({
        where: {
          id: { in: serviceIds },
          customerId,
        },
        data: {
          status: "ACTIVE",
          active: true,
          statusReason: "Kích hoạt đồng bộ khi khách hàng hoàn thành tiếp nhận hồ sơ",
          statusEffectiveAt: new Date(),
          statusUpdatedById: actor.userId,
        },
      });
    }
  await audit({
    userId: actor.userId,
    action: "customer.activate_all",
    entityType: "Customer",
    entityId: customerId,
    detail: `Kích hoạt khách hàng ${c.name} và ${serviceIds.length} dịch vụ`,
  }, tx);
  });

  return true;
}

export interface DiscrepancyResult {
  hasDiscrepancy: boolean;
  type: "NONE" | "MISSING_SERVICES" | "EXCESS_SERVICES" | "EXPIRED_CONTRACT_GRACE" | "UNAPPROVED_CONTRACT";
  message: string;
  contractCode?: string;
  contractId?: string;
  services: Array<{ serviceCatalogId: string; name: string; contractId?: string; contractCode?: string | null }>;
}

export async function checkCustomerContractDiscrepancy(
  actor: Actor,
  customerId: string
): Promise<DiscrepancyResult> {
  await assertCustomerInScope(actor, customerId);

  const [customer, contracts, services] = await Promise.all([
    prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true, name: true, serviceStatus: true },
    }),
    prisma.contract.findMany({
      where: { customerId, deletedAt: null },
      include: {
        items: {
          where: { serviceCatalogId: { not: null } },
          select: { id: true, name: true, serviceCatalogId: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.customerService.findMany({
      where: { customerId },
      include: {
        serviceCatalog: { select: { id: true, name: true, code: true } },
      },
    }),
  ]);

  if (!customer) {
    return { hasDiscrepancy: false, type: "NONE", message: "", services: [] };
  }

  const now = new Date();
  const activeContracts = effectiveContractDocuments(contracts.filter((contract) =>
    contract.docType !== "HOP_DONG" || !!documentStart(contract)), now);
  const draftContracts = contracts.filter((c) => c.status === "DRAFT");
  const expiredContracts = contracts.filter(
    (c) => c.status === "EXPIRED" || (c.status === "ACTIVE" && c.expireAt && new Date(c.expireAt) < now)
  );

  const activeServices = services.filter((s) => s.status === "ACTIVE");

  // Tập hợp các item dịch vụ từ các HĐ đang ACTIVE
  const activeContractItems = activeContracts.flatMap((c) => c.items.map((item) => ({ ...item, source: c })));
  const activeContractCatalogIds = new Set(activeContractItems.map((item) => item.serviceCatalogId));
  const activeServiceCatalogIds = new Set(activeServices.map((s) => s.serviceCatalogId));

  // Tình huống 1: THIẾU DỊCH VỤ (HĐ có mà CRM chưa ACTIVE)
  if (activeContracts.length > 0) {
    const missingItems = activeContractItems.filter((item) => item.serviceCatalogId && !activeServiceCatalogIds.has(item.serviceCatalogId));
    const missingServices = Array.from(new Map(missingItems.map((item) => [JSON.stringify([item.source.id, item.serviceCatalogId]), {
      serviceCatalogId: item.serviceCatalogId!, name: item.name,
      contractId: item.source.id, contractCode: item.source.contractCode,
    }])).values());
    if (missingServices.length) {
      const sourceIds = new Set(missingServices.map((service) => service.contractId));
      const contractCodes = [...new Set(missingServices.map((service) => service.contractCode).filter(Boolean))].join(", ");
      return {
        hasDiscrepancy: true,
        type: "MISSING_SERVICES",
        contractCode: contractCodes || undefined,
        contractId: sourceIds.size === 1 ? missingServices[0].contractId : undefined,
        message: `Hợp đồng${contractCodes ? ` [${contractCodes}]` : ""} đã có hiệu lực nhưng có ${missingServices.length} dịch vụ chưa được kích hoạt vận hành để sinh việc.`,
        services: missingServices,
      };
    }

    // Tình huống 2: THỪA DỊCH VỤ (CRM đang ACTIVE mà HĐ/Phụ lục mới đã cắt bỏ)
    const excessServices: Array<{ serviceCatalogId: string; name: string }> = [];
    for (const s of activeServices) {
      if (!activeContractCatalogIds.has(s.serviceCatalogId)) {
        excessServices.push({
          serviceCatalogId: s.serviceCatalogId,
          name: s.serviceCatalog.name,
        });
      }
    }

    if (excessServices.length > 0) {
      const contractCodes = activeContracts.map((c) => c.contractCode).filter(Boolean).join(", ");
      return {
        hasDiscrepancy: true,
        type: "EXCESS_SERVICES",
        contractCode: contractCodes || undefined,
        contractId: activeContracts[0]?.id,
        message: `Phát hiện ${excessServices.length} dịch vụ (${excessServices.map((s) => s.name).join(", ")}) không còn nằm trong Hợp đồng/Phụ lục có hiệu lực. Đề xuất dừng dịch vụ để tránh sinh thừa việc.`,
        services: excessServices,
      };
    }
  }

  // Tình huống 3: KÝ TRỄ (HĐ hết hạn nhưng dịch vụ vẫn chạy gối đầu)
  if (activeContracts.length === 0 && expiredContracts.length > 0 && activeServices.length > 0) {
    const latestExpired = expiredContracts[0];
    return {
      hasDiscrepancy: true,
      type: "EXPIRED_CONTRACT_GRACE",
      contractCode: latestExpired.contractCode || undefined,
      contractId: latestExpired.id,
      message: `Hợp đồng [${latestExpired.contractCode || "dịch vụ"}] đã hết hạn. Dịch vụ không được kích hoạt hoặc sinh việc mới cho đến khi có hợp đồng hiệu lực bao phủ dịch vụ.`,
      services: [],
    };
  }

  // Tình huống 4: DỊCH VỤ CHẠY MÀ HĐ CHƯA ACTIVE
  if (activeServices.length > 0 && activeContracts.length === 0 && expiredContracts.length === 0) {
    const latestDraft = draftContracts[0];
    return {
      hasDiscrepancy: true,
      type: "UNAPPROVED_CONTRACT",
      contractCode: latestDraft?.contractCode || undefined,
      contractId: latestDraft?.id,
      message: `Khách hàng đang có ${activeServices.length} dịch vụ đang chạy, nhưng chưa có Hợp đồng nào ở trạng thái có hiệu lực (ACTIVE). Vui lòng rà soát ký kết hợp đồng.`,
      services: [],
    };
  }

  return { hasDiscrepancy: false, type: "NONE", message: "", services: [] };
}

export async function syncCustomerServicesFromContracts(actor: Actor, customerId: string) {
  await requirePermission(actor.userId, actor.role, "services.sync");
  await assertCustomerInScope(actor, customerId);
  await requireEdit(actor);
  const result = await prisma.$transaction(async (tx) => {
  await lockCustomerLifecycle(tx, customerId);
  const now = new Date();
  const contracts = await tx.contract.findMany({
    where: { customerId, status: "ACTIVE", deletedAt: null },
    include: {
      items: {
        where: { serviceCatalogId: { not: null } },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const activeContracts = serviceContractCoverage(contracts, now).documents;
  if (activeContracts.length === 0) {
    throw new ValidationError("Không có Hợp đồng nào đang ở trạng thái có hiệu lực (ACTIVE) để đồng bộ.");
  }

  const activeContractItems = activeContracts.flatMap((c) => c.items.map((item) => ({ ...item, source: c })));
  const activeContractCatalogIds = new Set(
    activeContractItems.map((it) => it.serviceCatalogId).filter(Boolean) as string[]
  );

  const [customer, services] = await Promise.all([
    tx.customer.findUnique({
      where: { id: customerId },
      select: { id: true, serviceStatus: true, statusChangedAt: true, assigneeId: true, managerId: true },
    }),
    tx.customerService.findMany({
      where: { customerId },
      include: { contractLinks: { select: { id: true }, take: 1 } },
    }),
  ]);

  if (!customer) throw new NotFoundError("Không tìm thấy khách hàng");

  // 2. Dừng các dịch vụ đang ACTIVE nhưng không còn trong bất kỳ HĐ ACTIVE nào
  if (["PAUSED", "CHURNED", "DISSOLVED"].includes(customer.serviceStatus)) {
    throw new ValidationError("Cần tái kích hoạt hồ sơ khách hàng trước khi đồng bộ kích hoạt dịch vụ.");
  }
  const servicesToDecommission = services.filter(
    (s) => s.status === "ACTIVE" && !activeContractCatalogIds.has(s.serviceCatalogId)
  );

    const activeItemIds = activeContractItems.map((item) => item.id);
    await tx.customerServiceContractLink.updateMany({
      where: { customerService: { customerId }, status: "ACTIVE", OR: [{ contractServiceItemId: null }, { contractServiceItemId: { notIn: activeItemIds } }] },
      data: { status: "INACTIVE", endDate: now },
    });
    const prices = new Map<string, bigint>();
    activeContractItems.sort((a, b) => Number(documentStart(b.source)) - Number(documentStart(a.source))
      || Number(b.source.docType === "PHU_LUC") - Number(a.source.docType === "PHU_LUC"));
    // 1. Kích hoạt hoặc tạo mới các dịch vụ có trong HĐ
    for (const it of activeContractItems) {
      if (!it.serviceCatalogId) continue;
      const hasPrice = prices.has(it.serviceCatalogId);
      if (!hasPrice) prices.set(it.serviceCatalogId, it.unitPrice);
      const cycle = it.unit === "Quý" ? "QUY" : it.unit === "Năm" ? "NAM" : ["Gói", "Lần"].includes(it.unit ?? "") ? "VU_VIEC" : "THANG";
      const service = await tx.customerService.upsert({
        where: {
          customerId_serviceCatalogId: {
            customerId,
            serviceCatalogId: it.serviceCatalogId,
          },
        },
        update: hasPrice ? {} : {
          active: true,
          status: "ACTIVE",
          billingCycle: cycle,
          workFrequency: cycle,
          negotiatedPrice: it.unitPrice,
          startDate: documentStart(it.source), endDate: documentEnd(it.source),
          statusReason: `Đồng bộ kích hoạt từ Hợp đồng có hiệu lực (${activeContracts[0]?.contractCode || "HĐ"})`,
          statusEffectiveAt: new Date(),
          statusUpdatedById: actor.userId,
        },
        create: {
          customerId,
          serviceCatalogId: it.serviceCatalogId,
          active: true,
          status: "ACTIVE",
          billingCycle: cycle,
          workFrequency: cycle,
          negotiatedPrice: it.unitPrice,
          startDate: documentStart(it.source), endDate: documentEnd(it.source),
          assigneeId: customer.assigneeId || null,
          managerId: customer.managerId || null,
          statusReason: `Đồng bộ kích hoạt từ Hợp đồng có hiệu lực (${activeContracts[0]?.contractCode || "HĐ"})`,
          statusEffectiveAt: new Date(),
          statusUpdatedById: actor.userId,
        },
      });
      const link = await tx.customerServiceContractLink.findFirst({
        where: { customerServiceId: service.id, contractId: it.source.id, contractServiceItemId: it.id },
        select: { id: true },
      });
      if (link) await tx.customerServiceContractLink.update({ where: { id: link.id }, data: { status: "ACTIVE", endDate: null } });
      else await tx.customerServiceContractLink.create({
        data: { customerServiceId: service.id, contractId: it.source.id, contractServiceItemId: it.id, startDate: documentStart(it.source), createdById: actor.userId },
      });
    }

    if (servicesToDecommission.length > 0) {
      await tx.customerService.updateMany({
        where: {
          id: { in: servicesToDecommission.map((s) => s.id) },
          customerId,
        },
        data: {
          status: "ENDED",
          active: false,
          endDate: new Date(),
          statusReason: `Dừng dịch vụ do không còn trong Hợp đồng/Phụ lục mới nhất (${activeContracts[0]?.contractCode || "HĐ"})`,
          statusEffectiveAt: new Date(),
          statusUpdatedById: actor.userId,
        },
      });
    }

    // 3. Tự động chuyển trạng thái khách hàng sang ACTIVE nếu đang là LEAD hoặc REVIEWING
    if (customer.serviceStatus === "LEAD" || customer.serviceStatus === "REVIEWING") {
      await writeCustomerStatus(tx, customer, "ACTIVE", actor.userId, { effectiveDate: new Date(), reasonDetail: "Đồng bộ dịch vụ từ hợp đồng" }, { needsReview: false });
    }
    return { activeContracts, servicesToDecommission, activatedCount: prices.size };
  });
  const { activeContracts, servicesToDecommission } = result;

  await audit({
    userId: actor.userId,
    action: "customer.services.sync_from_contract",
    entityType: "Customer",
    entityId: customerId,
    detail: `Đồng bộ danh mục dịch vụ theo Hợp đồng [${activeContracts.map((c) => c.contractCode).filter(Boolean).join(", ")}]`,
  });

  return {
    success: true,
    activatedCount: result.activatedCount,
    deactivatedCount: servicesToDecommission.length,
  };
}

