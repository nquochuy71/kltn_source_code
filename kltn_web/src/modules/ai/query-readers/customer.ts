import { CustomerType, ServiceStatus, type Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere } from "@/lib/rbac";
import type { AiAccessContext } from "../permissions";
import {
  AI_AGGREGATE_FIELDS,
  assertAggregateField,
  countAggregateResult,
  groupAggregateResult,
  optionalText,
  readBaseFields,
  queryPageArgs,
  type QueryPlanResult,
} from "./shared";

export const CustomerReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("customer"),
  serviceStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(ServiceStatus).optional(),
  ),
  customerType: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(CustomerType).optional(),
  ),
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["referenceCode", "name", "createdAt", "serviceStatus"]).default("createdAt"),
  ),
  // Khai báo lại để giữ schema tự mô tả rõ khi đọc riêng file.
  search: optionalText,
});

export type CustomerReadQueryPlan = z.infer<typeof CustomerReadQueryPlanSchema>;

export async function readCustomers(
  plan: CustomerReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const scope = await getCustomerScopeWhere(access);
  const filters: Prisma.CustomerWhereInput[] = [];

  if (plan.search) {
    filters.push({
      OR: [
        { name: { contains: plan.search, mode: "insensitive" } },
        { taxCode: { contains: plan.search, mode: "insensitive" } },
        { referenceCode: { contains: plan.search, mode: "insensitive" } },
        { legalRepName: { contains: plan.search, mode: "insensitive" } },
      ],
    });
  }
  if (plan.serviceStatus) filters.push({ serviceStatus: plan.serviceStatus });
  if (plan.customerType) filters.push({ customerType: plan.customerType });

  const where: Prisma.CustomerWhereInput = { AND: [scope, ...filters] };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.customer);
  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.customer.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.customer.count({ where });
    if (field === "customerType") {
      const groups = await prisma.customer.groupBy({
        by: ["customerType"],
        where,
        orderBy: { customerType: "asc" },
        _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.customerType,
        value: group._count._all,
      })));
    }
    const groups = await prisma.customer.groupBy({
      by: ["serviceStatus"],
      where,
      orderBy: { serviceStatus: "asc" },
      _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.serviceStatus,
      value: group._count._all,
    })));
  }
  const orderBy: Prisma.CustomerOrderByWithRelationInput = {
    [plan.orderBy]: plan.orderDirection,
  };
  const [total, customers] = await prisma.$transaction([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      ...queryPageArgs(plan, orderBy),
      take: plan.limit,
      select: {
        id: true,
        referenceCode: true,
        name: true,
        taxCode: true,
        customerType: true,
        serviceStatus: true,
        legalRepName: true,
        createdAt: true,
        assignee: { select: { id: true, name: true } },
        manager: { select: { id: true, name: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: customers.length,
    results: customers.map((customer) => ({
      ...customer,
      assigneeId: customer.assignee?.id ?? null,
      assigneeName: customer.assignee?.name ?? null,
      managerId: customer.manager?.id ?? null,
      managerName: customer.manager?.name ?? null,
      createdAt: customer.createdAt.toISOString(),
    })),
  };
}
