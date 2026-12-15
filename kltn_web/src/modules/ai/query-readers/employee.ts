import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { getEmployeeScopeWhere } from "@/lib/access-scope";
import { prisma } from "@/lib/db";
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
  type QueryPlanResult,
} from "./shared";

export const EmployeeReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("employee"),
  departmentId: optionalText,
  active: optionalBoolean,
  period: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.string().regex(/^\d{4}-\d{2}$/).optional(),
  ),
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["name", "createdAt"]).default("name"),
  ),
});

export type EmployeeReadQueryPlan = z.infer<typeof EmployeeReadQueryPlanSchema>;

export async function readEmployees(
  plan: EmployeeReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const scope = await getEmployeeScopeWhere(access);
  const filters: Prisma.UserWhereInput[] = [];

  if (plan.search) {
    filters.push({
      OR: [
        { name: { contains: plan.search, mode: "insensitive" } },
        { email: { contains: plan.search, mode: "insensitive" } },
        { employeeProfile: { code: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  if (plan.departmentId) filters.push({ departmentId: plan.departmentId });
  if (plan.active !== undefined) filters.push({ active: plan.active });
  if (plan.period) {
    const [year, month] = plan.period.split("-").map(Number);
    const from = new Date(Date.UTC(year!, month! - 1, 1));
    const to = new Date(Date.UTC(year!, month!, 1));
    filters.push({ employeeProfile: { hireDate: { gte: from, lt: to } } });
  }

  const where: Prisma.UserWhereInput = { AND: [scope, ...filters] };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.employee);
  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.user.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.user.count({ where });
    if (field === "role") {
      const groups = await prisma.user.groupBy({ by: ["role"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.role,
        value: group._count._all,
      })));
    }
    if (field === "active") {
      const groups = await prisma.user.groupBy({ by: ["active"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.active,
        value: group._count._all,
      })));
    }
    const groups = await prisma.user.groupBy({ by: ["departmentId"], where, _count: { _all: true } });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.departmentId,
      value: group._count._all,
    })));
  }
  const orderBy: Prisma.UserOrderByWithRelationInput = {
    [plan.orderBy]: plan.orderDirection,
  };
  const [total, employees] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      ...queryPageArgs(plan, orderBy),
      take: plan.limit,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        createdAt: true,
        supervisor: { select: { id: true, name: true } },
        department: { select: { id: true, name: true, code: true } },
        position: { select: { id: true, name: true } },
        employeeProfile: {
          select: {
            code: true,
            contractType: true,
            employmentType: true,
            hireDate: true,
          },
        },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: employees.length,
    results: employees.map((employee) => ({
      ...employee,
      supervisorId: employee.supervisor?.id ?? null,
      supervisorName: employee.supervisor?.name ?? null,
      departmentId: employee.department?.id ?? null,
      departmentName: employee.department?.name ?? null,
      departmentCode: employee.department?.code ?? null,
      positionId: employee.position?.id ?? null,
      positionName: employee.position?.name ?? null,
      employeeCode: employee.employeeProfile?.code ?? null,
      contractType: employee.employeeProfile?.contractType ?? null,
      employmentType: employee.employeeProfile?.employmentType ?? null,
      hireDate: employee.employeeProfile?.hireDate?.toISOString() ?? null,
      createdAt: employee.createdAt.toISOString(),
      employeeProfile: employee.employeeProfile
        ? {
            ...employee.employeeProfile,
            hireDate: employee.employeeProfile.hireDate?.toISOString() ?? null,
          }
        : null,
    })),
  };
}
