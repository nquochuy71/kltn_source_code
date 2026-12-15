import "server-only";
import type { Prisma, Role, ServiceStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, hasPermissionAsync } from "@/lib/rbac";
import { getMobileAuthUser, mobileError } from "@/lib/mobile-auth";
import { AppError } from "@/lib/errors";
import { contractDate, documentEnd, documentStart } from "@/modules/contract/lifecycle";
import { hasSignedContractFileName } from "@/modules/contract/document-nature";

type Actor = { id: string; role: Role };
export type LookupPermission = "crm.view" | "contracts.view";

export async function withMobileLookup(request: Request, permission: LookupPermission | null,
  callback: (actor: Actor) => Promise<Response>): Promise<Response> {
  try {
    const user = await getMobileAuthUser(request);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục.", 401);
    if (permission && !await hasPermissionAsync(user.id, user.role, permission)) {
      return mobileError("FORBIDDEN", "Bạn không có quyền tra cứu dữ liệu này.", 403);
    }
    const response = await callback(user);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể tải dữ liệu tra cứu. Vui lòng thử lại.", 500);
  }
}

export async function lookupAccess(actor: Actor) {
  const [customers, contracts] = await Promise.all([
    hasPermissionAsync(actor.id, actor.role, "crm.view"),
    hasPermissionAsync(actor.id, actor.role, "contracts.view"),
  ]);
  return { customers, contracts };
}

const customerSelect = {
  id: true, name: true, fileCode: true, taxCode: true, serviceStatus: true,
  customerType: true, assignee: { select: { name: true } },
} satisfies Prisma.CustomerSelect;
const contacts = {
  orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
  select: { id: true, name: true, title: true, phone: true, email: true, isPrimary: true },
} satisfies Prisma.ContactFindManyArgs;
export const crmAttachmentWhere = {
  deletedAt: null, taskId: null, contractId: null, kind: { in: ["DOCUMENT", "OTHER"] },
  storageKey: { not: null },
} satisfies Prisma.AttachmentWhereInput;
export const customerStatusFilters = {
  ACTIVE: ["ACTIVE"], ONBOARDING: ["LEAD", "REVIEWING"], PAUSED: ["PAUSED"], ENDED: ["CHURNED", "DISSOLVED"],
} satisfies Record<string, ServiceStatus[]>;

const contractSelect = {
  id: true, customerId: true, contractCode: true, status: true, contractType: true,
  docType: true, serviceType: true, signedAt: true, serviceStartAt: true, serviceEndAt: true,
  effectiveAt: true, expireAt: true, terminationDate: true,
  customer: { select: { id: true, name: true, fileCode: true } },
} satisfies Prisma.ContractSelect;

const contractFees = { fee: true, grossFee: true, recurringNetFee: true, billingCycle: true } satisfies Prisma.ContractSelect;
const contractAttachmentWhere = { deletedAt: null, kind: "CONTRACT", manualUpload: true, storageKey: { not: null } } satisfies Prisma.AttachmentWhereInput;

function contractData<T extends Prisma.ContractGetPayload<{ select: typeof contractSelect }>>(contract: T, today = contractDate(new Date())) {
  const end = documentEnd(contract);
  const start = documentStart(contract);
  const daysRemaining = end ? (Date.parse(contractDate(end)) - Date.parse(today)) / 86_400_000 : null;
  return {
    ...contract, signedAt: contract.signedAt?.toISOString() ?? null,
    serviceStartAt: contract.serviceStartAt?.toISOString() ?? null,
    serviceEndAt: contract.serviceEndAt?.toISOString() ?? null,
    documentStart: start ? contractDate(start) : null,
    documentEnd: end ? contractDate(end) : null,
    daysRemaining,
    isExpiringSoon: contract.status === "ACTIVE" && daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 30,
  };
}

function feeData(contract: Prisma.ContractGetPayload<{ select: typeof contractFees }>) {
  return { recurringNetFee: contract.recurringNetFee?.toString() ?? null,
    value: (contract.grossFee ?? contract.fee)?.toString() ?? null, billingCycle: contract.billingCycle };
}

export async function listLookupCustomers(actor: Actor, q: string, page: number, limit: number, status?: keyof typeof customerStatusFilters) {
  const scope = await getCustomerScopeWhere({ userId: actor.id, role: actor.role });
  const where: Prisma.CustomerWhereInput = { AND: [scope, ...(status ? [{ serviceStatus: { in: customerStatusFilters[status] } }] : []), q ? { OR: [
    { name: { contains: q, mode: "insensitive" } },
    { fileCode: { contains: q, mode: "insensitive" } },
    { taxCode: { contains: q } },
    { contacts: { some: { phone: { contains: q }, deletedAt: null } } },
  ] } : {}] };
  const [totalItems, items] = await Promise.all([
    prisma.customer.count({ where }),
    prisma.customer.findMany({ where, select: { ...customerSelect, contacts: { ...contacts, where: { deletedAt: null }, take: 1 } }, orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (page - 1) * limit, take: limit }),
  ]);
  return { items: items.map(({ contacts, ...item }) => ({ ...item, primaryContact: contacts[0] ?? null })), pagination: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) } };
}

export async function getLookupCustomer(actor: Actor, id: string) {
  const scope = await getCustomerScopeWhere({ userId: actor.id, role: actor.role });
  const customer = await prisma.customer.findFirst({ where: { AND: [scope, { id }] },
    select: { ...customerSelect, address: true, legalRepName: true, legalRepTitle: true, establishedAt: true,
      businessField: true, taxAgent: true, vatMethod: true, taxPeriod: true, firstTaxPeriod: true,
      accountingSoft: true, invoiceSoft: true, hasPayrollBhxh: true, manager: { select: { name: true } },
      executor: { select: { name: true } }, contacts: { ...contacts, where: { deletedAt: null } },
      recurringServices: { orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: {
        id: true, billingCycle: true, status: true, note: true, serviceCatalog: { select: { name: true } },
      } },
      attachments: { where: crmAttachmentWhere, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, originalName: true, contentType: true, size: true, createdAt: true } },
    } });
  if (!customer) return null;
  const canViewContracts = await hasPermissionAsync(actor.id, actor.role, "contracts.view");
  const contracts = canViewContracts ? await prisma.contract.findMany({ where: { customerId: id, deletedAt: null },
    select: contractSelect, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }) : [];
  const { recurringServices, ...profile } = customer;
  return { ...profile, services: recurringServices, primaryContact: customer.contacts[0] ?? null, contracts: contracts.map(row => contractData(row)), canViewContracts };
}

export async function getLookupCustomerAttachment(actor: Actor, customerId: string, attachmentId: string) {
  const scope = await getCustomerScopeWhere({ userId: actor.id, role: actor.role });
  return prisma.attachment.findFirst({
    where: { ...crmAttachmentWhere, id: attachmentId, customerId, customer: scope },
    select: { id: true, storageKey: true, originalName: true, contentType: true, size: true },
  });
}

export async function listLookupContracts(actor: Actor, q: string, page: number, limit: number,
  filters: { status?: string; contractType?: string; docType?: string } = {}) {
  const scope = await getCustomerScopeWhere({ userId: actor.id, role: actor.role });
  const where: Prisma.ContractWhereInput = { deletedAt: null, customer: scope,
    status: filters.status, contractType: filters.contractType, docType: filters.docType,
    ...(q ? { OR: [
      { contractCode: { contains: q, mode: "insensitive" as const } },
      { customer: { name: { contains: q, mode: "insensitive" as const } } },
      { customer: { fileCode: { contains: q, mode: "insensitive" as const } } },
    ] } : {}) };
  const [totalItems, rows] = await Promise.all([
    prisma.contract.count({ where }),
    prisma.contract.findMany({ where, select: { ...contractSelect, ...contractFees }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit, take: limit }),
  ]);
  return { items: rows.map(({ fee, grossFee, recurringNetFee, billingCycle, ...row }) => ({
    ...contractData(row), ...feeData({ fee, grossFee, recurringNetFee, billingCycle }),
  })), pagination: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) } };
}

export async function getLookupContract(actor: Actor, id: string) {
  const scope = await getCustomerScopeWhere({ userId: actor.id, role: actor.role });
  const related = { id: true, contractCode: true, status: true, accumulateToParent: true, signedAt: true } satisfies Prisma.ContractSelect;
  const contract = await prisma.contract.findFirst({ where: { id, deletedAt: null, customer: scope }, select: {
    ...contractSelect, ...contractFees, vatPercent: true, netFee: true, discountPercent: true, note: true, paymentTerms: true,
    customerRep: true, accumulateToParent: true, addendumContent: true,
    customer: { select: { id: true, name: true, fileCode: true, taxCode: true, legalRepName: true } },
    items: { orderBy: { order: "asc" }, select: { id: true, name: true, unit: true, period: true, unitPrice: true, amount: true, applicablePeriod: true, oldUnitPrice: true } },
    parent: { select: { ...related, customerId: true, deletedAt: true } },
    children: { where: { deletedAt: null, docType: "PHU_LUC", customer: scope }, select: related, orderBy: [{ effectiveAt: "desc" }, { id: "desc" }] },
    attachments: { where: contractAttachmentWhere, select: { id: true, originalName: true, contentType: true, size: true, createdAt: true }, orderBy: { createdAt: "desc" } },
  } });
  if (!contract) return null;
  const { children, parent, items, fee, grossFee, recurringNetFee, billingCycle, attachments, netFee, ...data } = contract;
  return {
    ...contractData(data), ...feeData({ fee, grossFee, recurringNetFee, billingCycle }), netFee: netFee?.toString() ?? null,
    parent: parent?.customerId === contract.customer.id && !parent.deletedAt ? { id: parent.id, contractCode: parent.contractCode } : null,
    appendices: children,
    attachments: attachments.map(file => ({ ...file, resemblesSigned: hasSignedContractFileName(file.originalName) })),
    items: items.map(item => ({ ...item, unitPrice: String(item.unitPrice), amount: String(item.amount), oldUnitPrice: item.oldUnitPrice?.toString() ?? null })),
    canExport: await hasPermissionAsync(actor.id, actor.role, "contracts.docx"),
  };
}

export async function getLookupContractAttachment(actor: Actor, contractId: string, id: string) {
  const scope = await getCustomerScopeWhere({ userId: actor.id, role: actor.role });
  return prisma.attachment.findFirst({ where: { ...contractAttachmentWhere, id, contractId, contract: { deletedAt: null, customer: scope } },
    select: { id: true, originalName: true, contentType: true, storageKey: true, size: true } });
}
