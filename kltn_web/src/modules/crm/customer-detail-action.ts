"use server";

import { z } from "zod";
import { getActor } from "@/lib/actor";
import { runSafe } from "@/lib/action";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, canManageCustomerRecord, requirePermission } from "@/lib/rbac";
import { formatDate, daysUntil } from "@/lib/format";
import { VIETNAM_TAX_CODE_REGEX } from "@/lib/tax-validator";
import { toCustomerFormData } from "./customer-profile-data";
import { getCustomerServicesWithContracts, checkCustomerContractDiscrepancy } from "./service";

export async function getCustomerDetailAction(customerId: unknown) {
  return runSafe(async () => {
    const id = z.string().min(1).max(128).parse(customerId);
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    await requirePermission(actor.userId, actor.role, "crm.view");
    const scope = await getCustomerScopeWhere(actor);
    const customer = await prisma.customer.findFirst({
      where: { AND: [{ id }, scope] },
      include: {
        assignee: { select: { id: true, name: true } },
        manager: { select: { id: true, name: true } },
        executor: { select: { id: true, name: true } },
        contacts: { where: { deletedAt: null } },
        attachments: {
          where: { deletedAt: null },
          select: { id: true, originalName: true, storageKey: true, size: true, createdAt: true },
        },
        contracts: {
          where: { deletedAt: null },
          select: { id: true, contractCode: true, contractType: true, serviceType: true, expireAt: true, grossFee: true, status: true },
        },
      },
    });

    if (!customer) throw new NotFoundError("Không tìm thấy hồ sơ khách hàng.");


    const customFieldDefinitions = await prisma.customFieldDefinition.findMany({
      where: { entityType: "CUSTOMER", active: true },
      orderBy: { order: "asc" },
    });

    const canEdit = await canManageCustomerRecord(actor, customer);
    const [statuses, onboarding, linkedLeads, staff] = await Promise.all([
      prisma.customerStatusHistory.findMany({ where: { customerId: id }, include: { changedBy: { select: { id: true, name: true, role: true } } } }),
      prisma.onboardingHistory.findMany({ where: { customerId: id }, include: { changedBy: { select: { id: true, name: true, role: true } } } }),
      prisma.lead.findMany({ where: { linkedCustomerId: id }, select: { id: true } }),
      canEdit ? prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    ]);
    const conversions = linkedLeads.length ? await prisma.auditLog.findMany({
      where: { action: "lead.convert", entityId: { in: linkedLeads.map((lead) => lead.id) } },
      select: { id: true, createdAt: true, user: { select: { id: true, name: true, role: true } } },
    }) : [];
    const yearlyItems = await prisma.leadItem.findMany({
      where: {
        status: "ACTIVE",
        applicablePeriod: { not: null },
        lead: { linkedCustomerId: customer.id, status: "WON", deletedAt: null },
        serviceCatalog: { OR: [{ code: "KT-BCTC-QTN" }, { serviceType: "YEARLY" }] },
      },
      select: { id: true, leadId: true, serviceName: true, applicablePeriod: true, serviceCatalogId: true },
      orderBy: [{ applicablePeriod: "desc" }, { id: "asc" }],
    });
    const contractedYears = yearlyItems.length ? await prisma.contractServiceItem.findMany({
      where: {
        serviceCatalogId: { in: yearlyItems.flatMap((item) => item.serviceCatalogId ? [item.serviceCatalogId] : []) },
        contract: { customerId: customer.id, deletedAt: null },
      },
      select: { serviceCatalogId: true, applicablePeriod: true, contractId: true, contract: { select: { status: true } } },
    }) : [];
    const yearlyServices = yearlyItems.filter((item, index) =>
      /^\d{4}$/.test(item.applicablePeriod ?? "") && yearlyItems.findIndex((other) =>
        other.serviceCatalogId === item.serviceCatalogId && other.applicablePeriod === item.applicablePeriod) === index);
    const [customerServices, discrepancy] = await Promise.all([
      getCustomerServicesWithContracts(actor, customer.id),
      checkCustomerContractDiscrepancy(actor, customer.id),
    ]);

    // Check uncontracted services
    const uncontractedServices = customerServices.filter(
      (s) => s.status !== "ENDED" && !!s.activationBlockedReason
    );
    const hasUncontractedServices = uncontractedServices.length > 0;

    // Check existing draft contracts for this customer
    const draftContracts = customer.contracts.filter((c) => c.status === "DRAFT");
    const latestDraftContract = draftContracts[0];

    // Only query won lead if there is NO draft contract already created
    const latestWonLead = hasUncontractedServices && !latestDraftContract
      ? await prisma.lead.findFirst({
          where: { linkedCustomerId: customer.id, status: "WON" },
          orderBy: { updatedAt: "desc" },
          select: { id: true, title: true },
        })
      : null;

    // Reminders
    const reminders: string[] = [];
    const isCompany = customer.customerType === "DOANH_NGHIEP";
    const taxIdentifier = (customer.taxCode || (!isCompany ? customer.identityCard : null))?.trim();
    if ((isCompany && !taxIdentifier) || (taxIdentifier && (!VIETNAM_TAX_CODE_REGEX.test(taxIdentifier) || (isCompany && taxIdentifier.length === 12)))) {
      reminders.push("Cần rà soát mã số thuế hoặc số định danh trong hồ sơ khách hàng.");
    }
    const renewN = 30;
    for (const ct of customer.contracts) {
      const dd = daysUntil(ct.expireAt);
      if (dd != null && dd <= renewN && dd >= 0) {
        reminders.push(`Hợp đồng "${ct.contractCode || "dịch vụ"}" sắp hết hạn (còn ${dd} ngày — nhắc trước ${renewN} ngày).`);
      }
    }

    const pauseDays = customer.serviceStatus === "PAUSED" ? daysUntil(customer.pausedUntil) : null;
    if (pauseDays != null) {
      reminders.push(
        pauseDays < 0
          ? `Đã QUÁ hạn tạm ngừng ${-pauseDays} ngày (${formatDate(customer.pausedUntil)}) — cần gia hạn hoặc cho hoạt động lại.`
          : `Hạn tạm ngừng còn ${pauseDays} ngày (${formatDate(customer.pausedUntil)}) — chuẩn bị gia hạn / hoạt động lại.`
      );
    }

    const assignedStaff = [customer.manager, customer.assignee, customer.executor].filter((member) => member !== null);
    const editorStaff = [...new Map([...staff, ...assignedStaff].map((member) => [member.id, member])).values()];
    const services = customerServices.map((service) => ({
      id: service.id, customerId: service.customerId, billingCycle: service.billingCycle,
      workFrequency: service.workFrequency, active: service.active, status: service.status,
      statusReason: service.statusReason, activationBlockedReason: service.activationBlockedReason,
      statusEffectiveAt: service.statusEffectiveAt, startDate: service.startDate, endDate: service.endDate,
      negotiatedPrice: service.negotiatedPrice, note: service.note, createdAt: service.createdAt,
      assignee: service.assignee, manager: service.manager, statusUpdatedBy: service.statusUpdatedBy,
      serviceCatalog: {
        id: service.serviceCatalog.id, code: service.serviceCatalog.code, name: service.serviceCatalog.name,
        category: service.serviceCatalog.category, taskCategory: service.serviceCatalog.taskCategory,
      },
      contractLinks: service.contractLinks.map(({ id, status, contract, contractServiceItem }) => ({ id, status, contract, contractServiceItem })),
    }));
    return {
      customer: {
        ...toCustomerFormData(customer),
        createdAt: customer.createdAt, pipelineStage: customer.pipelineStage,
        contacts: customer.contacts, contracts: customer.contracts,
        attachments: customer.attachments.map(({ storageKey, ...attachment }) => ({ ...attachment, hasFile: Boolean(storageKey) })),
      },
      viewerUserId: actor.userId, canEdit, staff: editorStaff, statuses, onboarding, conversions,
      reminders, services, discrepancy, uncontractedCount: uncontractedServices.length,
      latestDraftContract, latestWonLead, yearlyServices, contractedYears, customFieldDefinitions,
    };
  });
}
