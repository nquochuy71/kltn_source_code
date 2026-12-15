import {
  CustomerType,
  DocumentStatus,
  LeadStatus,
  OnboardingStatus,
  type Prisma,
} from "@prisma/client";
import { z } from "zod";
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

export const LeadReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("lead"),
  leadStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(LeadStatus).optional(),
  ),
  customerType: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(CustomerType).optional(),
  ),
  assigneeId: optionalText,
  leadSource: optionalText,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["title", "value", "status", "expectedCloseDate", "createdAt"]).default("createdAt"),
  ),
});

export const ContactReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("contact"),
  customerId: optionalText,
  department: optionalText,
  isPrimary: optionalBoolean,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["name", "department", "createdAt"]).default("createdAt"),
  ),
});

export const CustomerOnboardingReadQueryPlanSchema = z.object({
  ...readBaseFields,
  resource: z.literal("customer_onboarding"),
  customerId: optionalText,
  onboardingStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(OnboardingStatus).optional(),
  ),
  documentStatus: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.nativeEnum(DocumentStatus).optional(),
  ),
  requiredOnly: optionalBoolean,
  summaryOnly: optionalBoolean,
  orderBy: z.preprocess(
    (value) => value === null || value === "" ? undefined : value,
    z.enum(["name", "onboardingStatus", "createdAt"]).default("createdAt"),
  ),
});

export type LeadReadQueryPlan = z.infer<typeof LeadReadQueryPlanSchema>;
export type ContactReadQueryPlan = z.infer<typeof ContactReadQueryPlanSchema>;
export type CustomerOnboardingReadQueryPlan = z.infer<typeof CustomerOnboardingReadQueryPlanSchema>;

export async function readLeads(
  plan: LeadReadQueryPlan,
): Promise<QueryPlanResult> {
  const filters: Prisma.LeadWhereInput[] = [{ deletedAt: null }];
  if (plan.leadStatus) filters.push({ status: plan.leadStatus });
  if (plan.customerType) filters.push({ customerType: plan.customerType });
  if (plan.assigneeId) filters.push({ assigneeId: plan.assigneeId });
  if (plan.leadSource) {
    filters.push({ source: { contains: plan.leadSource, mode: "insensitive" } });
  }
  if (plan.search) {
    filters.push({
      OR: [
        { title: { contains: plan.search, mode: "insensitive" } },
        { companyName: { contains: plan.search, mode: "insensitive" } },
        { taxCode: { contains: plan.search, mode: "insensitive" } },
        { contactName: { contains: plan.search, mode: "insensitive" } },
        { contactPhone: { contains: plan.search, mode: "insensitive" } },
      ],
    });
  }
  const where: Prisma.LeadWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.lead);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.lead.count({ where }));
  }
  if (plan.aggregate?.operation === "sum" || plan.aggregate?.operation === "average") {
    const total = await prisma.lead.count({ where });
    if (plan.aggregate.operation === "sum") {
      const aggregate = await prisma.lead.aggregate({ where, _sum: { value: true } });
      return scalarAggregateResult(plan.resource, total, "sum", "value", aggregate._sum.value);
    }
    const aggregate = await prisma.lead.aggregate({ where, _avg: { value: true } });
    return scalarAggregateResult(plan.resource, total, "average", "value", aggregate._avg.value);
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.lead.count({ where });
    if (field === "status") {
      const groups = await prisma.lead.groupBy({
        by: ["status"],
        where,
        orderBy: { status: "asc" },
        _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.status,
        value: group._count._all,
      })));
    }
    if (field === "source") {
      const groups = await prisma.lead.groupBy({
        by: ["source"],
        where,
        orderBy: { source: "asc" },
        _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.source,
        value: group._count._all,
      })));
    }
    const groups = await prisma.lead.groupBy({
      by: ["assigneeId"],
      where,
      orderBy: { assigneeId: "asc" },
      _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.assigneeId,
      value: group._count._all,
    })));
  }

  const [total, leads] = await prisma.$transaction([
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        title: true,
        companyName: true,
        taxCode: true,
        contactName: true,
        contactPhone: true,
        contactEmail: true,
        value: true,
        status: true,
        source: true,
        expectedCloseDate: true,
        probability: true,
        lostReason: true,
        customerType: true,
        createdAt: true,
        assignee: { select: { id: true, name: true } },
        linkedCustomer: { select: { id: true, referenceCode: true, name: true } },
        items: {
          where: { status: "ACTIVE" },
          select: { id: true, serviceName: true, quantity: true, amount: true },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: leads.length,
    results: leads.map((lead) => ({
      ...lead,
      value: Number(lead.value),
      expectedCloseDate: lead.expectedCloseDate?.toISOString() ?? null,
      createdAt: lead.createdAt.toISOString(),
      assigneeId: lead.assignee?.id ?? null,
      assigneeName: lead.assignee?.name ?? null,
      linkedCustomerId: lead.linkedCustomer?.id ?? null,
      linkedCustomerReferenceCode: lead.linkedCustomer?.referenceCode ?? null,
      linkedCustomerName: lead.linkedCustomer?.name ?? null,
      serviceCount: lead.items.length,
      items: lead.items.map((item) => ({ ...item, amount: Number(item.amount) })),
    })),
  };
}

export async function readContacts(
  plan: ContactReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const customerScope = await getCustomerScopeWhere(access);
  const filters: Prisma.ContactWhereInput[] = [
    { deletedAt: null },
    { customer: customerScope },
  ];
  if (plan.customerId) filters.push({ customerId: plan.customerId });
  if (plan.department) {
    filters.push({ department: { contains: plan.department, mode: "insensitive" } });
  }
  if (plan.isPrimary !== undefined) filters.push({ isPrimary: plan.isPrimary });
  if (plan.search) {
    filters.push({
      OR: [
        { name: { contains: plan.search, mode: "insensitive" } },
        { title: { contains: plan.search, mode: "insensitive" } },
        { phone: { contains: plan.search, mode: "insensitive" } },
        { email: { contains: plan.search, mode: "insensitive" } },
        { customer: { name: { contains: plan.search, mode: "insensitive" } } },
        { customer: { taxCode: { contains: plan.search, mode: "insensitive" } } },
      ],
    });
  }
  const where: Prisma.ContactWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.contact);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.contact.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const field = plan.aggregate.field!;
    const total = await prisma.contact.count({ where });
    if (field === "isPrimary") {
      const groups = await prisma.contact.groupBy({
        by: ["isPrimary"],
        where,
        orderBy: { isPrimary: "asc" },
        _count: { _all: true },
      });
      return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
        key: group.isPrimary,
        value: group._count._all,
      })));
    }
    const groups = await prisma.contact.groupBy({
      by: ["department"],
      where,
      orderBy: { department: "asc" },
      _count: { _all: true },
    });
    return groupAggregateResult(plan.resource, total, field, groups.map((group) => ({
      key: group.department,
      value: group._count._all,
    })));
  }

  const [total, contacts] = await prisma.$transaction([
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        name: true,
        title: true,
        department: true,
        phone: true,
        email: true,
        isPrimary: true,
        note: true,
        createdAt: true,
        customer: { select: { id: true, referenceCode: true, name: true, taxCode: true } },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: contacts.length,
    results: contacts.map((contact) => ({
      ...contact,
      customerId: contact.customer.id,
      customerReferenceCode: contact.customer.referenceCode,
      customerName: contact.customer.name,
      customerTaxCode: contact.customer.taxCode,
      createdAt: contact.createdAt.toISOString(),
    })),
  };
}

export async function readCustomerOnboarding(
  plan: CustomerOnboardingReadQueryPlan,
  access: AiAccessContext,
): Promise<QueryPlanResult> {
  const customerScope = await getCustomerScopeWhere(access);
  const filters: Prisma.CustomerWhereInput[] = [customerScope];
  if (plan.customerId) filters.push({ id: plan.customerId });
  if (plan.onboardingStatus) filters.push({ onboardingStatus: plan.onboardingStatus });
  if (plan.documentStatus || plan.requiredOnly !== undefined) {
    filters.push({
      onboardingDocuments: {
        some: {
          ...(plan.documentStatus ? { status: plan.documentStatus } : {}),
          ...(plan.requiredOnly !== undefined ? { required: plan.requiredOnly } : {}),
        },
      },
    });
  }
  if (plan.search) {
    filters.push({
      OR: [
        { name: { contains: plan.search, mode: "insensitive" } },
        { taxCode: { contains: plan.search, mode: "insensitive" } },
        { referenceCode: { contains: plan.search, mode: "insensitive" } },
        { onboardingDocuments: { some: { name: { contains: plan.search, mode: "insensitive" } } } },
      ],
    });
  }
  const where: Prisma.CustomerWhereInput = { AND: filters };
  assertAggregateField(plan.aggregate, AI_AGGREGATE_FIELDS.customer_onboarding);

  if (plan.aggregate?.operation === "count") {
    return countAggregateResult(plan.resource, await prisma.customer.count({ where }));
  }
  if (plan.aggregate?.operation === "groupBy") {
    const groups = await prisma.customer.groupBy({
      by: ["onboardingStatus"],
      where,
      orderBy: { onboardingStatus: "asc" },
      _count: { _all: true },
    });
    const total = groups.reduce((sum, group) => sum + group._count._all, 0);
    return groupAggregateResult(plan.resource, total, "onboardingStatus", groups.map((group) => ({
      key: group.onboardingStatus,
      value: group._count._all,
    })));
  }

  if (plan.summaryOnly) {
    const [total, groups, customers] = await prisma.$transaction([
      prisma.customer.count({ where }),
      prisma.customer.groupBy({
        by: ["onboardingStatus"],
        where,
        orderBy: { onboardingStatus: "asc" },
        _count: { _all: true },
      }),
      prisma.customer.findMany({
        where,
        ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
        take: plan.limit,
        select: {
          id: true,
          referenceCode: true,
          name: true,
          taxCode: true,
          customerType: true,
          onboardingStatus: true,
          createdAt: true,
        },
      }),
    ]);
    const onboardingGroups = groups as unknown as Array<{
      onboardingStatus: string | null;
      _count: { _all: number };
    }>;

    return {
      resource: plan.resource,
      action: plan.action,
      scopeApplied: true,
      total,
      rowCount: customers.length,
      breakdown: {
        field: "onboardingStatus",
        groups: onboardingGroups.map((group) => ({
          key: group.onboardingStatus,
          value: group._count._all,
        })),
      },
      results: customers.map((customer) => ({
        ...customer,
        createdAt: customer.createdAt.toISOString(),
      })),
    };
  }

  const [total, customers] = await prisma.$transaction([
    prisma.customer.count({ where }),
    prisma.customer.findMany({
      where,
      ...queryPageArgs(plan, { [plan.orderBy]: plan.orderDirection }),
      take: plan.limit,
      select: {
        id: true,
        referenceCode: true,
        name: true,
        taxCode: true,
        customerType: true,
        onboardingStatus: true,
        createdAt: true,
        onboardingDocuments: {
          select: {
            id: true,
            name: true,
            required: true,
            status: true,
            note: true,
            verifiedAt: true,
            verifiedBy: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        onboardingHistories: {
          select: {
            fromStatus: true,
            toStatus: true,
            reason: true,
            changedAt: true,
            changedBy: { select: { id: true, name: true } },
          },
          orderBy: { changedAt: "desc" },
          take: 1,
        },
      },
    }),
  ]);

  return {
    resource: plan.resource,
    action: plan.action,
    scopeApplied: true,
    total,
    rowCount: customers.length,
    results: customers.map((customer) => {
      const requiredDocuments = customer.onboardingDocuments.filter((document) => document.required);
      const latestHistory = customer.onboardingHistories[0] ?? null;
      return {
        id: customer.id,
        referenceCode: customer.referenceCode,
        name: customer.name,
        taxCode: customer.taxCode,
        customerType: customer.customerType,
        onboardingStatus: customer.onboardingStatus,
        totalDocuments: customer.onboardingDocuments.length,
        requiredDocuments: requiredDocuments.length,
        missingRequiredDocuments: requiredDocuments.filter((document) => document.status === "MISSING").length,
        pendingVerificationDocuments: requiredDocuments.filter((document) => document.status === "SUBMITTED").length,
        verifiedDocuments: customer.onboardingDocuments.filter((document) => document.status === "VERIFIED").length,
        documents: customer.onboardingDocuments.map((document) => ({
          ...document,
          verifiedAt: document.verifiedAt?.toISOString() ?? null,
          verifiedById: document.verifiedBy?.id ?? null,
          verifiedByName: document.verifiedBy?.name ?? null,
        })),
        latestTransition: latestHistory ? {
          fromStatus: latestHistory.fromStatus,
          toStatus: latestHistory.toStatus,
          reason: latestHistory.reason,
          changedAt: latestHistory.changedAt.toISOString(),
          changedById: latestHistory.changedBy.id,
          changedByName: latestHistory.changedBy.name,
        } : null,
        createdAt: customer.createdAt.toISOString(),
      };
    }),
  };
}
