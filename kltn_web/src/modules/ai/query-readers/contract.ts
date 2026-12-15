import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { getContractScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import type { AiAccessContext } from "../permissions";
import {
  AI_AGGREGATE_FIELDS,
  assertAggregateField,
  countAggregateResult,
  groupAggregateResult,
  optionalText,
  readBaseFields,
  queryPageArgs,
  scalarAggregateResult,
  type QueryPlanResult,
} from "./shared";

export const ContractReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("contract"),
  contractStatus: optionalText,
  contractType: optionalText,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["contractCode", "status", "effectiveAt", "expireAt", "createdAt"]).default("createdAt"),
  ),
});

export type ContractReadQueryPlan = z.infer<typeof ContractReadQueryPlanSchema>;

export async function readContracts(
  plan: ContractReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const scope = await getContractScopeWhere(access);
  const filters: Prisma.ContractWhereInput[] = [];

  if (plan.search) {
    filters.push({
      OR: [
        { contractCode: { contains: plan.search, mode: "insensitive" } },
        { serviceType: { contains: plan.search, mode: "insensitive" } },
        { customer: { name: { contains: plan.search, mode: "insensitive" } } },
        { customer: { referenceCode: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  if (plan.contractStatus) filters.push({ status: plan.contractStatus });
  if (plan.contractType) filters.push({ contractType: plan.contractType });

  const where: Prisma.ContractWhereInput = { AND: [scope, ...filters] };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.contract);
  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.contract.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const { operation, field } = plan.aggregate;
    const total = await prisma.contract.count({ where });
    if (field === "netFee") {
      if (operation === "sum") {
        const aggregate = await prisma.contract.aggregate({ where, _sum: { netFee: true } });
        return scalarAggregateResult(plan.resource, total, operation, field, aggregate._sum.netFee);
      }
      const aggregate = await prisma.contract.aggregate({ where, _avg: { netFee: true } });
      return scalarAggregateResult(plan.resource, total, operation, field, aggregate._avg.netFee);
    }
    if (field === "vatFee") {
      if (operation === "sum") {
        const aggregate = await prisma.contract.aggregate({ where, _sum: { vatFee: true } });
        return scalarAggregateResult(plan.resource, total, operation, field, aggregate._sum.vatFee);
      }
      const aggregate = await prisma.contract.aggregate({ where, _avg: { vatFee: true } });
      return scalarAggregateResult(plan.resource, total, operation, field, aggregate._avg.vatFee);
    }
    if (operation === "sum") {
      const aggregate = await prisma.contract.aggregate({ where, _sum: { grossFee: true } });
      return scalarAggregateResult(plan.resource, total, operation, field!, aggregate._sum.grossFee);
    }
    const aggregate = await prisma.contract.aggregate({ where, _avg: { grossFee: true } });
    return scalarAggregateResult(plan.resource, total, operation, field!, aggregate._avg.grossFee);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.contract.count({ where });
    if (field === "status") {
      const groups = await prisma.contract.groupBy({ by: ["status"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.status,
        value: group._count._all,
      })));
    }
    if (field === "contractType") {
      const groups = await prisma.contract.groupBy({ by: ["contractType"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.contractType,
        value: group._count._all,
      })));
    }
    const groups = await prisma.contract.groupBy({ by: ["serviceType"], where, _count: { _all: true } });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.serviceType,
      value: group._count._all,
    })));
  }
  const orderBy: Prisma.ContractOrderByWithRelationInput = {
    [plan.orderBy]: plan.orderDirection,
  };
  const [total, contracts] = await prisma.$transaction([
    prisma.contract.count({ where }),
    prisma.contract.findMany({
      where,
      ...queryPageArgs(plan, orderBy),
      take: plan.limit,
      select: {
        id: true,
        contractCode: true,
        contractType: true,
        docType: true,
        serviceType: true,
        status: true,
        effectiveAt: true,
        expireAt: true,
        netFee: true,
        vatFee: true,
        grossFee: true,
        currency: true,
        createdAt: true,
        customer: { select: { id: true, name: true, referenceCode: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: contracts.length,
    results: contracts.map((contract) => ({
      ...contract,
      customerId: contract.customer.id,
      customerName: contract.customer.name,
      customerReferenceCode: contract.customer.referenceCode,
      netFee: contract.netFee === null ? null : Number(contract.netFee),
      vatFee: contract.vatFee === null ? null : Number(contract.vatFee),
      grossFee: contract.grossFee === null ? null : Number(contract.grossFee),
      effectiveAt: contract.effectiveAt?.toISOString() ?? null,
      expireAt: contract.expireAt?.toISOString() ?? null,
      createdAt: contract.createdAt.toISOString(),
    })),
  };
}
