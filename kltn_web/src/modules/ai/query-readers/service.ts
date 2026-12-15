import {
  CustomerServiceStatus,
  ServiceType,
  TaxPeriodType,
  type Prisma,
} from "@prisma/client";
import { z } from "zod";
import { getContractScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere } from "@/lib/rbac";
import type { AiAccessContext } from "../permissions";
import {
  AI_AGGREGATE_FIELDS,
  assertAggregateField,
  countAggregateResult,
  groupAggregateResult,
  optionalBoolean,
  optionalText,
  readBaseFields,
  queryPageArgs,
  scalarAggregateResult,
  type QueryPlanResult,
} from "./shared";

export const ServiceCatalogReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("service_catalog"),
  active: optionalBoolean,
  category: optionalText,
  serviceType: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(ServiceType).optional(),
  ),
  taxPeriodType: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(TaxPeriodType).optional(),
  ),
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["code", "name", "basePrice", "createdAt"]).default("createdAt"),
  ),
});

export const CustomerServiceReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("customer_service"),
  customerId: optionalText,
  serviceCatalogId: optionalText,
  customerServiceStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(CustomerServiceStatus).optional(),
  ),
  billingCycle: optionalText,
  workFrequency: optionalText,
  active: optionalBoolean,
  assigneeId: optionalText,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["status", "negotiatedPrice", "startDate", "endDate", "createdAt"]).default("createdAt"),
  ),
});

export const ContractServiceItemReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("contract_service_item"),
  contractId: optionalText,
  serviceCatalogId: optionalText,
  contractStatus: optionalText,
  period: optionalText,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["order", "name", "period", "unitPrice", "amount", "createdAt"]).default("createdAt"),
  ),
});

export type ServiceCatalogReadQueryPlan = z.infer<typeof ServiceCatalogReadQueryPlanSchema>;
export type CustomerServiceReadQueryPlan = z.infer<typeof CustomerServiceReadQueryPlanSchema>;
export type ContractServiceItemReadQueryPlan = z.infer<typeof ContractServiceItemReadQueryPlanSchema>;

export async function readServiceCatalog(
  plan: ServiceCatalogReadQueryPlan,
): Promise<QueryPlanResult> {
  const filters: Prisma.ServiceCatalogWhereInput[] = [];
  if (plan.active !== undefined) filters.push({ active: plan.active });
  if (plan.category) filters.push({ category: plan.category });
  if (plan.serviceType) filters.push({ serviceType: plan.serviceType });
  if (plan.taxPeriodType) filters.push({ taxPeriodType: plan.taxPeriodType });
  if (plan.search) {
    filters.push({
      OR: [
        { code: { contains: plan.search, mode: "insensitive" } },
        { name: { contains: plan.search, mode: "insensitive" } },
        { category: { contains: plan.search, mode: "insensitive" } },
        { description: { contains: plan.search, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.ServiceCatalogWhereInput = filters.length > 0 ? { AND: filters } : {};
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.service_catalog);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.serviceCatalog.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const total = await prisma.serviceCatalog.count({ where });
    if (plan.aggregate.operation === "sum") {
      const aggregate = await prisma.serviceCatalog.aggregate({ where, _sum: { basePrice: true } });
      return scalarAggregateResult(plan.resource, total, "sum", "basePrice", aggregate._sum.basePrice);
    }
    const aggregate = await prisma.serviceCatalog.aggregate({ where, _avg: { basePrice: true } });
    return scalarAggregateResult(plan.resource, total, "average", "basePrice", aggregate._avg.basePrice);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.serviceCatalog.count({ where });
    if (field === "active") {
      const groups = await prisma.serviceCatalog.groupBy({
        by: ["active"], where, orderBy: { active: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.active,
        value: group._count._all,
      })));
    }
    if (field === "serviceType") {
      const groups = await prisma.serviceCatalog.groupBy({
        by: ["serviceType"], where, orderBy: { serviceType: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.serviceType,
        value: group._count._all,
      })));
    }
    if (field === "taxPeriodType") {
      const groups = await prisma.serviceCatalog.groupBy({
        by: ["taxPeriodType"], where, orderBy: { taxPeriodType: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.taxPeriodType,
        value: group._count._all,
      })));
    }
    const groups = await prisma.serviceCatalog.groupBy({
      by: ["category"], where, orderBy: { category: "asc" }, _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.category,
      value: group._count._all,
    })));
  }

  const [total, services] = await prisma.$transaction([
    prisma.serviceCatalog.count({ where }),
    prisma.serviceCatalog.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        code: true,
        name: true,
        category: true,
        description: true,
        basePrice: true,
        unit: true,
        active: true,
        serviceType: true,
        taxPeriodType: true,
        billingCycles: true,
        vatPercent: true,
        currency: true,
        tags: true,
        createdAt: true,
        taskCategory: { select: { id: true, code: true, name: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: services.length,
    results: services.map((service) => ({
      id: service.id,
      code: service.code,
      name: service.name,
      category: service.category,
      description: service.description,
      basePrice: Number(service.basePrice),
      unit: service.unit,
      active: service.active,
      serviceType: service.serviceType,
      taxPeriodType: service.taxPeriodType,
      billingCycles: service.billingCycles,
      vatPercent: service.vatPercent,
      currency: service.currency,
      tags: service.tags,
      taskCategoryId: service.taskCategory?.id ?? null,
      taskCategoryCode: service.taskCategory?.code ?? null,
      taskCategoryName: service.taskCategory?.name ?? null,
      createdAt: service.createdAt.toISOString(),
    })),
  };
}

export async function readCustomerServices(
  plan: CustomerServiceReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const customerScope = await getCustomerScopeWhere(access);
  const filters: Prisma.CustomerServiceWhereInput[] = [{ customer: customerScope }];
  if (plan.customerId) filters.push({ customerId: plan.customerId });
  if (plan.serviceCatalogId) filters.push({ serviceCatalogId: plan.serviceCatalogId });
  if (plan.customerServiceStatus) filters.push({ status: plan.customerServiceStatus });
  if (plan.billingCycle) filters.push({ billingCycle: plan.billingCycle });
  if (plan.workFrequency) filters.push({ workFrequency: plan.workFrequency });
  if (plan.active !== undefined) filters.push({ active: plan.active });
  if (plan.assigneeId) filters.push({ assigneeId: plan.assigneeId });
  if (plan.search) {
    filters.push({
      OR: [
        { customer: { name: { contains: plan.search, mode: "insensitive" } } },
        { customer: { taxCode: { contains: plan.search, mode: "insensitive" } } },
        { customer: { referenceCode: { contains: plan.search, mode: "insensitive" } } },
        { serviceCatalog: { name: { contains: plan.search, mode: "insensitive" } } },
        { serviceCatalog: { code: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  const where: Prisma.CustomerServiceWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.customer_service);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.customerService.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const total = await prisma.customerService.count({ where });
    if (plan.aggregate.operation === "sum") {
      const aggregate = await prisma.customerService.aggregate({ where, _sum: { negotiatedPrice: true } });
      return scalarAggregateResult(plan.resource, total, "sum", "negotiatedPrice", aggregate._sum.negotiatedPrice);
    }
    const aggregate = await prisma.customerService.aggregate({ where, _avg: { negotiatedPrice: true } });
    return scalarAggregateResult(plan.resource, total, "average", "negotiatedPrice", aggregate._avg.negotiatedPrice);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.customerService.count({ where });
    if (field === "active") {
      const groups = await prisma.customerService.groupBy({
        by: ["active"], where, orderBy: { active: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.active,
        value: group._count._all,
      })));
    }
    if (field === "status") {
      const groups = await prisma.customerService.groupBy({
        by: ["status"], where, orderBy: { status: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.status,
        value: group._count._all,
      })));
    }
    if (field === "billingCycle") {
      const groups = await prisma.customerService.groupBy({
        by: ["billingCycle"], where, orderBy: { billingCycle: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.billingCycle,
        value: group._count._all,
      })));
    }
    if (field === "workFrequency") {
      const groups = await prisma.customerService.groupBy({
        by: ["workFrequency"], where, orderBy: { workFrequency: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.workFrequency,
        value: group._count._all,
      })));
    }
    const groups = await prisma.customerService.groupBy({
      by: ["serviceCatalogId"], where, orderBy: { serviceCatalogId: "asc" }, _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.serviceCatalogId,
      value: group._count._all,
    })));
  }

  const [total, customerServices] = await prisma.$transaction([
    prisma.customerService.count({ where }),
    prisma.customerService.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        billingCycle: true,
        workFrequency: true,
        active: true,
        status: true,
        statusReason: true,
        statusEffectiveAt: true,
        startDate: true,
        endDate: true,
        negotiatedPrice: true,
        createdAt: true,
        customer: { select: { id: true, referenceCode: true, name: true, taxCode: true } },
        serviceCatalog: { select: { id: true, code: true, name: true, unit: true, serviceType: true } },
        manager: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true } },
        executor: { select: { id: true, name: true } },
        contractLinks: {
          where: { status: "ACTIVE" },
          select: {
            id: true,
            status: true,
            startDate: true,
            endDate: true,
            contract: { select: { id: true, contractCode: true, status: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: customerServices.length,
    results: customerServices.map((service) => ({
      id: service.id,
      billingCycle: service.billingCycle,
      workFrequency: service.workFrequency,
      active: service.active,
      status: service.status,
      statusReason: service.statusReason,
      statusEffectiveAt: service.statusEffectiveAt?.toISOString() ?? null,
      startDate: service.startDate?.toISOString() ?? null,
      endDate: service.endDate?.toISOString() ?? null,
      negotiatedPrice: service.negotiatedPrice === null ? null : Number(service.negotiatedPrice),
      customerId: service.customer.id,
      customerReferenceCode: service.customer.referenceCode,
      customerName: service.customer.name,
      customerTaxCode: service.customer.taxCode,
      serviceCatalogId: service.serviceCatalog.id,
      serviceCode: service.serviceCatalog.code,
      serviceName: service.serviceCatalog.name,
      serviceUnit: service.serviceCatalog.unit,
      serviceType: service.serviceCatalog.serviceType,
      managerId: service.manager?.id ?? null,
      managerName: service.manager?.name ?? null,
      assigneeId: service.assignee?.id ?? null,
      assigneeName: service.assignee?.name ?? null,
      executorId: service.executor?.id ?? null,
      executorName: service.executor?.name ?? null,
      contracts: service.contractLinks.map((link) => ({
        linkId: link.id,
        status: link.status,
        startDate: link.startDate?.toISOString() ?? null,
        endDate: link.endDate?.toISOString() ?? null,
        contractId: link.contract.id,
        contractCode: link.contract.contractCode,
        contractStatus: link.contract.status,
      })),
      createdAt: service.createdAt.toISOString(),
    })),
  };
}

export async function readContractServiceItems(
  plan: ContractServiceItemReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const contractScope = await getContractScopeWhere(access);
  const filters: Prisma.ContractServiceItemWhereInput[] = [{ contract: contractScope }];
  if (plan.contractId) filters.push({ contractId: plan.contractId });
  if (plan.serviceCatalogId) filters.push({ serviceCatalogId: plan.serviceCatalogId });
  if (plan.contractStatus) filters.push({ contract: { status: plan.contractStatus } });
  if (plan.period) filters.push({ period: plan.period });
  if (plan.search) {
    filters.push({
      OR: [
        { name: { contains: plan.search, mode: "insensitive" } },
        { contract: { contractCode: { contains: plan.search, mode: "insensitive" } } },
        { contract: { customer: { name: { contains: plan.search, mode: "insensitive" } } } },
        { serviceCatalog: { name: { contains: plan.search, mode: "insensitive" } } },
        { serviceCatalog: { code: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  const where: Prisma.ContractServiceItemWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.contract_service_item);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.contractServiceItem.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const total = await prisma.contractServiceItem.count({ where });
    const field = plan.aggregate.field!;
    if (field === "unitPrice") {
      if (plan.aggregate.operation === "sum") {
        const aggregate = await prisma.contractServiceItem.aggregate({ where, _sum: { unitPrice: true } });
        return scalarAggregateResult(plan.resource, total, "sum", field, aggregate._sum.unitPrice);
      }
      const aggregate = await prisma.contractServiceItem.aggregate({ where, _avg: { unitPrice: true } });
      return scalarAggregateResult(plan.resource, total, "average", field, aggregate._avg.unitPrice);
    }
    if (plan.aggregate.operation === "sum") {
      const aggregate = await prisma.contractServiceItem.aggregate({ where, _sum: { amount: true } });
      return scalarAggregateResult(plan.resource, total, "sum", field, aggregate._sum.amount);
    }
    const aggregate = await prisma.contractServiceItem.aggregate({ where, _avg: { amount: true } });
    return scalarAggregateResult(plan.resource, total, "average", field, aggregate._avg.amount);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.contractServiceItem.count({ where });
    if (field === "unit") {
      const groups = await prisma.contractServiceItem.groupBy({
        by: ["unit"], where, orderBy: { unit: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.unit,
        value: group._count._all,
      })));
    }
    if (field === "period") {
      const groups = await prisma.contractServiceItem.groupBy({
        by: ["period"], where, orderBy: { period: "asc" }, _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.period,
        value: group._count._all,
      })));
    }
    const groups = await prisma.contractServiceItem.groupBy({
      by: ["serviceCatalogId"], where, orderBy: { serviceCatalogId: "asc" }, _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.serviceCatalogId,
      value: group._count._all,
    })));
  }

  const [total, items] = await prisma.$transaction([
    prisma.contractServiceItem.count({ where }),
    prisma.contractServiceItem.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        order: true,
        name: true,
        unit: true,
        period: true,
        unitPrice: true,
        amount: true,
        scopeIncluded: true,
        scopeExcluded: true,
        applicablePeriod: true,
        documentVolume: true,
        createdAt: true,
        contract: {
          select: {
            id: true,
            contractCode: true,
            status: true,
            customer: { select: { id: true, referenceCode: true, name: true } },
          },
        },
        serviceCatalog: { select: { id: true, code: true, name: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: items.length,
    results: items.map((item) => ({
      id: item.id,
      order: item.order,
      name: item.name,
      unit: item.unit,
      period: item.period,
      unitPrice: Number(item.unitPrice),
      amount: Number(item.amount),
      scopeIncluded: item.scopeIncluded,
      scopeExcluded: item.scopeExcluded,
      applicablePeriod: item.applicablePeriod,
      documentVolume: item.documentVolume,
      contractId: item.contract.id,
      contractCode: item.contract.contractCode,
      contractStatus: item.contract.status,
      customerId: item.contract.customer.id,
      customerReferenceCode: item.contract.customer.referenceCode,
      customerName: item.contract.customer.name,
      serviceCatalogId: item.serviceCatalog?.id ?? null,
      serviceCode: item.serviceCatalog?.code ?? null,
      serviceName: item.serviceCatalog?.name ?? null,
      createdAt: item.createdAt.toISOString(),
    })),
  };
}
