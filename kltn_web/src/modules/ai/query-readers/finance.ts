import {
  PaymentLedgerKind,
  type Prisma,
} from "@prisma/client";
import { z } from "zod";
import {
  getInvoiceScopeWhere,
  getPaymentScopeWhere,
} from "@/lib/access-scope";
import { prisma } from "@/lib/db";
import { invoiceStateWhere } from "@/modules/finance/invoice-query";
import { invoicePaymentStatus, isInvoiceOverdue } from "@/modules/finance/invoice-status";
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

export const InvoiceReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("invoice"),
  invoiceStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    // Keep saved dashboards compatible: these are query predicates, not stored states.
    z.enum(["DRAFT", "POSTED", "SENT", "UNPAID", "PARTIAL", "PAID", "OVERDUE"]).optional(),
  ),
  period: optionalText,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["number", "amount", "issueDate", "dueDate", "createdAt"]).default("issueDate"),
  ),
});

export const PaymentReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("payment"),
  paymentKind: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(PaymentLedgerKind).optional(),
  ),
  period: optionalText,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["amount", "paidDate", "createdAt"]).default("paidDate"),
  ),
});

export type InvoiceReadQueryPlan = z.infer<typeof InvoiceReadQueryPlanSchema>;
export type PaymentReadQueryPlan = z.infer<typeof PaymentReadQueryPlanSchema>;

export async function readInvoices(
  plan: InvoiceReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const scope = await getInvoiceScopeWhere(access);
  const filters: Prisma.InvoiceWhereInput[] = [];

  if (plan.search) {
    filters.push({
      OR: [
        { number: { contains: plan.search, mode: "insensitive" } },
        { referenceCode: { contains: plan.search, mode: "insensitive" } },
        { customer: { name: { contains: plan.search, mode: "insensitive" } } },
        { customer: { taxCode: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  const now = new Date();
  if (plan.invoiceStatus) {
    const state = plan.invoiceStatus;
    filters.push(invoiceStateWhere(
      state === "OVERDUE" ? { overdue: true }
        : state === "PAID" || state === "PARTIAL" || state === "UNPAID" ? { paymentStatus: state }
          : { status: state === "SENT" ? "POSTED" : state }, now,
    ));
  }
  if (plan.period) filters.push({ period: plan.period });
  if (plan.aggregate?.field === "remainingAmount") filters.push({ status: { not: "DRAFT" } });

  const where: Prisma.InvoiceWhereInput = { AND: [scope, ...filters] };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.invoice);
  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.invoice.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const { operation, field } = plan.aggregate;
    const total = await prisma.invoice.count({ where });
    if (field === "amount") {
      if (operation === "sum") {
        const aggregate = await prisma.invoice.aggregate({ where, _sum: { amount: true } });
        return scalarAggregateResult(plan.resource, total, operation, field, aggregate._sum.amount);
      }
      const aggregate = await prisma.invoice.aggregate({ where, _avg: { amount: true } });
      return scalarAggregateResult(plan.resource, total, operation, field, aggregate._avg.amount);
    }
    if (field === "remainingAmount") {
      const aggregate = await prisma.invoice.aggregate({
        where,
        _sum: { amount: true, paidAmount: true },
      });
      const remainingAmount = Number(aggregate._sum.amount ?? 0)
        - Number(aggregate._sum.paidAmount ?? 0);
      const value = operation === "average" && total > 0
        ? remainingAmount / total
        : remainingAmount;
      return scalarAggregateResult(plan.resource, total, operation, field, value);
    }
    if (operation === "sum") {
      const aggregate = await prisma.invoice.aggregate({ where, _sum: { paidAmount: true } });
      return scalarAggregateResult(plan.resource, total, operation, field!, aggregate._sum.paidAmount);
    }
    const aggregate = await prisma.invoice.aggregate({ where, _avg: { paidAmount: true } });
    return scalarAggregateResult(plan.resource, total, operation, field!, aggregate._avg.paidAmount);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.invoice.count({ where });
    if (field === "status") {
      const groups = await prisma.invoice.groupBy({ by: ["status"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.status,
        value: group._count._all,
      })));
    }
    const groups = await prisma.invoice.groupBy({ by: ["period"], where, _count: { _all: true } });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.period,
      value: group._count._all,
    })));
  }
  const orderBy: Prisma.InvoiceOrderByWithRelationInput = {
    [plan.orderBy]: plan.orderDirection,
  };
  const [total, invoices] = await prisma.$transaction([
    prisma.invoice.count({ where }),
    prisma.invoice.findMany({
      where,
      ...queryPageArgs(plan, orderBy),
      take: plan.limit,
      select: {
        id: true,
        number: true,
        referenceCode: true,
        amount: true,
        paidAmount: true,
        status: true,
        period: true,
        issueDate: true,
        dueDate: true,
        paidDate: true,
        currency: true,
        customer: { select: { id: true, name: true, referenceCode: true } },
        contract: { select: { id: true, contractCode: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: invoices.length,
    results: invoices.map((invoice) => ({
      ...invoice,
      paymentStatus: invoicePaymentStatus(invoice),
      isOverdue: isInvoiceOverdue(invoice, now),
      customerId: invoice.customer.id,
      customerName: invoice.customer.name,
      customerReferenceCode: invoice.customer.referenceCode,
      contractId: invoice.contract?.id ?? null,
      contractCode: invoice.contract?.contractCode ?? null,
      amount: Number(invoice.amount),
      paidAmount: Number(invoice.paidAmount),
      remainingAmount: invoice.status === "DRAFT" ? 0 : Number(invoice.amount - invoice.paidAmount),
      issueDate: invoice.issueDate?.toISOString() ?? null,
      dueDate: invoice.dueDate?.toISOString() ?? null,
      paidDate: invoice.paidDate?.toISOString() ?? null,
    })),
  };
}

export async function readPayments(
  plan: PaymentReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const scope = await getPaymentScopeWhere(access);
  const filters: Prisma.PaymentLedgerWhereInput[] = [];

  if (plan.search) {
    filters.push({
      OR: [
        { customer: { name: { contains: plan.search, mode: "insensitive" } } },
        { customer: { taxCode: { contains: plan.search, mode: "insensitive" } } },
        { invoice: { number: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  if (plan.paymentKind) filters.push({ kind: plan.paymentKind });
  if (plan.period) filters.push({ period: plan.period });

  const where: Prisma.PaymentLedgerWhereInput = { AND: [scope, ...filters] };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.payment);
  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.paymentLedger.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const { operation, field } = plan.aggregate;
    if (field !== "amount") throw new Error("Trường tổng hợp thu tiền không được hỗ trợ");
    const total = await prisma.paymentLedger.count({ where });
    if (operation === "sum") {
      const aggregate = await prisma.paymentLedger.aggregate({ where, _sum: { amount: true } });
      return scalarAggregateResult(plan.resource, total, operation, field!, aggregate._sum.amount);
    }
    const aggregate = await prisma.paymentLedger.aggregate({ where, _avg: { amount: true } });
    return scalarAggregateResult(plan.resource, total, operation, field!, aggregate._avg.amount);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.paymentLedger.count({ where });
    if (field === "kind") {
      const groups = await prisma.paymentLedger.groupBy({ by: ["kind"], where, _count: { _all: true } });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.kind,
        value: group._count._all,
      })));
    }
    const groups = await prisma.paymentLedger.groupBy({ by: ["period"], where, _count: { _all: true } });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.period,
      value: group._count._all,
    })));
  }
  const orderBy: Prisma.PaymentLedgerOrderByWithRelationInput = {
    [plan.orderBy]: plan.orderDirection,
  };
  const [total, payments] = await prisma.$transaction([
    prisma.paymentLedger.count({ where }),
    prisma.paymentLedger.findMany({
      where,
      ...queryPageArgs(plan, orderBy),
      take: plan.limit,
      select: {
        id: true,
        amount: true,
        kind: true,
        period: true,
        paidDate: true,
        note: true,
        createdAt: true,
        customer: { select: { id: true, name: true, referenceCode: true } },
        invoice: { select: { id: true, number: true } },
        recordedBy: { select: { id: true, name: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: payments.length,
    results: payments.map((payment) => ({
      ...payment,
      customerId: payment.customer.id,
      customerName: payment.customer.name,
      customerReferenceCode: payment.customer.referenceCode,
      invoiceId: payment.invoice?.id ?? null,
      invoiceNumber: payment.invoice?.number ?? null,
      recordedById: payment.recordedBy?.id ?? null,
      recordedByName: payment.recordedBy?.name ?? null,
      amount: Number(payment.amount),
      paidDate: payment.paidDate.toISOString(),
      createdAt: payment.createdAt.toISOString(),
    })),
  };
}
