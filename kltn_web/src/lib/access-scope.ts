import type { Prisma } from "@prisma/client";
import type { PolicySubject } from "@/lib/access-policy";
import { getCustomerScopeWhere, getSubordinateUserIds } from "@/lib/rbac";

const activeRecord = { deletedAt: null } as const;

export async function getTaskScopeWhere(
  subject: PolicySubject,
): Promise<Prisma.TaskWhereInput> {
  if (subject.role === "CEO" || subject.role === "MANAGER") {
    return { ...activeRecord };
  }

  const assignmentConditions: Prisma.TaskWhereInput[] = [
    { assigneeId: subject.userId },

    { managerId: subject.userId },
    { executorId: subject.userId },
  ];

  return {
    ...activeRecord,
    OR: [
      ...assignmentConditions,
      {
        children: {
          some: {
            deletedAt: null,
            OR: assignmentConditions,
          },
        },
      },
    ],
  };
}

export async function getContractScopeWhere(
  subject: PolicySubject,
): Promise<Prisma.ContractWhereInput> {
  return {
    ...activeRecord,
    customer: await getCustomerScopeWhere(subject),
  };
}

function canViewAllFinance(subject: PolicySubject): boolean {
  return subject.role === "CEO" || subject.role === "MANAGER" || subject.role === "FINANCE";
}

export async function getInvoiceScopeWhere(
  subject: PolicySubject,
): Promise<Prisma.InvoiceWhereInput> {
  if (canViewAllFinance(subject)) return { ...activeRecord };
  return {
    ...activeRecord,
    customer: await getCustomerScopeWhere(subject),
  };
}

export async function getPaymentScopeWhere(
  subject: PolicySubject,
): Promise<Prisma.PaymentLedgerWhereInput> {
  if (canViewAllFinance(subject)) return { ...activeRecord };
  return {
    ...activeRecord,
    customer: await getCustomerScopeWhere(subject),
  };
}

export async function getEmployeeScopeWhere(
  subject: PolicySubject,
): Promise<Prisma.UserWhereInput> {
  const base: Prisma.UserWhereInput = { deletedAt: null };
  if (subject.role === "CEO" || subject.role === "HR") return base;

  if (subject.role === "MANAGER") {
    const subordinateIds = await getSubordinateUserIds(subject.userId);
    return { ...base, id: { in: [subject.userId, ...subordinateIds] } };
  }

  return { ...base, id: subject.userId };
}
