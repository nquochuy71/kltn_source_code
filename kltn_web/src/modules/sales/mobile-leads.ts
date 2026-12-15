import "server-only";
import { z } from "zod";
import { LeadStatus, CustomerType, type Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, hasEffectivePermission } from "@/lib/rbac";
import { taxCodeVariants } from "@/lib/tax-validator";
import { leadScope, requireLeadAccess } from "./access";
import { openLeadTaxWhere } from "./lead-intake";
import { audit } from "@/lib/audit";
import { NotFoundError } from "@/lib/errors";
import type { Role } from "@prisma/client";

type User = { id: string; role: Role };
export const mobileTaxCode = z.string().max(32).transform(value => value.replace(/[^\d]/g, ""))
  .pipe(z.string().regex(/^(?:\d{10}|\d{12}|\d{13})$/, "MST/CCCD phải có 10, 12 hoặc 13 chữ số."));
export const mobileLeadId = z.string().min(1).max(128);
export const mobileLeadInput = z.object({
  customerType: z.enum([CustomerType.DOANH_NGHIEP, CustomerType.HO_KINH_DOANH]),
  companyName: z.string().trim().min(1, "Nhập tên công ty hoặc hộ kinh doanh.").max(200),
  contactPhone: z.string().trim().regex(/^\+?[0-9() -]{8,15}$/, "Số điện thoại không hợp lệ."),
  contactName: z.string().trim().max(255).optional(),
  contactEmail: z.string().trim().max(255).optional(),
  legalRepName: z.string().trim().max(255).optional(),
  taxCode: mobileTaxCode.optional(),
  address: z.string().trim().max(500).optional(),
  taxAgent: z.string().trim().max(255).optional(),
  source: z.string().trim().max(100).optional(),
  note: z.string().trim().max(4000).optional(),
  linkedCustomerId: mobileLeadId.optional(),
});
export const mobileLeadFilters = z.object({
  q: z.string().trim().max(120).optional(), status: z.nativeEnum(LeadStatus).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(50).default(20),
});

const leadSummary = {
  id: true, title: true, companyName: true, customerType: true, taxCode: true, status: true,
  contactName: true, contactPhone: true, source: true, value: true,
} satisfies Prisma.LeadSelect;

export async function listMobileLeads(user: User, { q, status, page, limit }: z.infer<typeof mobileLeadFilters>) {
  await requireLeadAccess(user.id, user.role, "sales.view");
  const filters: Prisma.LeadWhereInput = { status };
  if (q) {
    const contains = { contains: q, mode: "insensitive" as const };
    filters.OR = [{ companyName: contains }, { taxCode: contains }, { contactName: contains }, { contactPhone: contains }, { title: contains }, { id: q }];
  }
  const where = { AND: [await leadScope(user.id, user.role), filters] };
  const [items, totalItems, canCreate] = await Promise.all([
    prisma.lead.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit, select: leadSummary }),
    prisma.lead.count({ where }),
    hasEffectivePermission(user.id, "sales.create", user.role),
  ]);
  return { items: items.map(item => ({ ...item, value: String(item.value) })), page, totalPages: Math.ceil(totalItems / limit), canCreate };
}

export async function getMobileLead(user: User, id: string) {
  await requireLeadAccess(user.id, user.role, "sales.view");
  const lead = await prisma.lead.findFirst({
    where: { AND: [{ id }, await leadScope(user.id, user.role)] },
    select: { ...leadSummary, address: true, legalRepName: true, contactEmail: true, taxAgent: true, note: true,
      items: { where: { status: { not: "REMOVED" } }, select: { id: true, serviceName: true, billingType: true, applicablePeriod: true, quantity: true, amount: true } } },
  });
  if (!lead) throw new NotFoundError("Không tìm thấy cơ hội bán hàng.");
  const [notes, canNote, canQuote] = await Promise.all([
    prisma.auditLog.findMany({ where: { entityType: "Lead", entityId: id, action: "sales.lead.quick_note" },
      select: { id: true, detail: true, createdAt: true, user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 50 }),
    hasEffectivePermission(user.id, "sales.edit", user.role),
    hasEffectivePermission(user.id, "sales.quote", user.role),
  ]);
  return { ...lead, value: String(lead.value), items: lead.items.map(item => ({ ...item, amount: String(item.amount) })),
    notes: notes.map(item => ({ id: item.id, text: item.detail, author: item.user?.name ?? null, createdAt: item.createdAt })),
    canNote, canQuote, hasQuote: lead.items.length > 0 };
}

export async function addMobileLeadNote(user: User, id: string, note: string) {
  await requireLeadAccess(user.id, user.role, "sales.edit", id);
  await audit({ userId: user.id, entityType: "Lead", entityId: id, action: "sales.lead.quick_note", detail: note });
  return { id };
}

export async function checkMobileLeadTax(user: User, value: string) {
  await requireLeadAccess(user.id, user.role, "sales.create");
  const [customer, lead] = await Promise.all([
    prisma.customer.findFirst({ where: { AND: [
      await getCustomerScopeWhere({ userId: user.id, role: user.role }),
      { OR: [{ taxCode: { in: taxCodeVariants(value) } }, { identityCard: value }] },
    ] }, select: { id: true, name: true, fileCode: true, taxCode: true, customerType: true, address: true, legalRepName: true, taxAgent: true,
      contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1, select: { name: true, phone: true, email: true } },
    } }),
    prisma.lead.findFirst({ where: openLeadTaxWhere(value), select: { id: true } }),
  ]);
  return { customer, hasOpenLead: Boolean(lead) };
}
