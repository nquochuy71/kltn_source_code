"use server";

import { z } from "zod";
import { getActor } from "@/lib/actor";
import { runSafe } from "@/lib/action";
import { ForbiddenError } from "@/lib/errors";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, getUserEffectivePermissions, hasEffectivePermission, requirePermission } from "@/lib/rbac";
import { homNayIso } from "@/lib/date-vn";
import { formatDate } from "@/lib/format";
import type { ContractInitial } from "./ContractForm";
import { getContract, getContractFamily } from "./service";
import { isAddendumParentAt } from "./lifecycle";
import { contractActivationBlockReason } from "./activation";

const di = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export async function getContractDetailAction(contractId: unknown) {
  return runSafe(async () => {
    const id = z.string().min(1).max(128).parse(contractId);
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    const { userId, role } = actor;
    await requirePermission(userId, role, "contracts.view");
    const c = await getContract(actor, id);
    const scopeWhere = await getCustomerScopeWhere({ userId, role });
    const [customers, family, serviceCatalogs] = await Promise.all([
      prisma.customer.findMany({
        where: scopeWhere,
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          fileCode: true,
          address: true,
          taxCode: true,
          legalRepName: true,
          legalRepTitle: true,
          customerType: true,
        },
      }),
      getContractFamily(actor, id),
      prisma.serviceCatalog.findMany({
        where: { OR: [{ active: true }, { id: { in: c.items.flatMap((item) => item.serviceCatalogId ? [item.serviceCatalogId] : []) } }] },
        orderBy: [{ category: "asc" }, { name: "asc" }],
        select: {
          id: true,
          code: true,
          name: true,
          category: true,
          basePrice: true,
          unit: true,
          active: true,
          serviceType: true,
          taxPeriodType: true,
        },
      }),
    ]);

    const serializedCatalogs = serviceCatalogs.map((sc) => ({
      id: sc.id,
      code: sc.code,
      name: sc.name,
      category: sc.category,
      basePrice: Number(sc.basePrice),
      unit: sc.unit,
      active: sc.active,
      serviceType: sc.serviceType,
      taxPeriodType: sc.taxPeriodType,
    }));

    const permissions = await getUserEffectivePermissions(userId);
    const noteOnly = c.status === "ACTIVE";
    const editableStatus = noteOnly || c.status === "DRAFT";
    const locked = !permissions.includes("contracts.edit") || !editableStatus;
    const initial: ContractInitial = {
      id: c.id,
      updatedAt: c.updatedAt.toISOString(),
      customerId: c.customerId,
      docType: c.docType,
      contractType: c.contractType,
      templateKind: c.docType === "PHU_LUC" ? "addendum" : "company",
      status: c.status || undefined,
      contractCode: c.contractCode,
      abbr: c.abbr,
      vatPercent: c.vatPercent,
      discountPercent: c.discountPercent,
      billingCycle: c.billingCycle,
      recurringNetFee: c.recurringNetFee?.toString() ?? null,
      paymentTerms: c.paymentTerms,
      signedAt: di(c.signedAt),
      effectiveAt: di(c.effectiveAt),
      serviceStartAt: di(c.serviceStartAt),
      serviceEndAt: di(c.serviceEndAt),
      employeeRange: c.employeeRange,
      expireAt: di(c.expireAt),
      customerRep: c.customerRep,
      customerRepGender: c.customerRepGender,
      customerRepTitle: c.customerRepTitle,
      partyAPhone: c.partyAPhone,

      note: c.note,
      refContractNo: c.refContractNo,
      refContractDate: di(c.refContractDate),
      addendumContent: c.addendumContent,
      accumulateToParent: c.accumulateToParent,
      parentContractId: c.parentContractId,
      items: c.items.map((it) => ({
        name: it.name,
        unit: it.unit ?? "Tháng",
        period: it.period ?? "",
        unitPrice: it.unitPrice.toString(),
        applicablePeriod: it.applicablePeriod,
        scopeIncluded: it.scopeIncluded,
        scopeExcluded: it.scopeExcluded,
        documentVolume: it.documentVolume,
        oldUnitPrice: it.oldUnitPrice != null ? it.oldUnitPrice.toString() : undefined,
        oldVatPercent: it.oldVatPercent ?? undefined,
        newVatPercent: it.newVatPercent ?? undefined,
        serviceCatalogId: it.serviceCatalogId,
      })),
    };

    return {
      c: {
        id: c.id, customerId: c.customerId, parentContractId: c.parentContractId, docType: c.docType,
        contractCode: c.contractCode, contractType: c.contractType, status: c.status, billingCycle: c.billingCycle,
        recurringNetFee: c.recurringNetFee?.toString() ?? null,
      },
      docs: c.attachments.map((a) => ({
        id: a.id, originalName: a.originalName, dateLabel: formatDate(a.createdAt),
        updatedAt: (a.updatedAt ?? a.createdAt).getTime(), manualUpload: a.manualUpload,
      })),
      addendumEligible: isAddendumParentAt(c, new Date()),
      defaultDraftDate: c.status === "DRAFT" && !locked ? homNayIso() : undefined,
      activationBlockedReason: contractActivationBlockReason(c),
      canActivate: await hasEffectivePermission(userId, "contracts.activate"),
      billingItems: c.items.map((item) => ({ unit: item.unit, unitPrice: item.unitPrice.toString() })),
      customers, family, serializedCatalogs, permissions, initial, locked, noteOnly,
    };
  });
}
