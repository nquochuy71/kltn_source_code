import { getCustomerScopeWhere, hasEffectivePermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
import { NotificationService } from "./service";

export async function invoiceNotificationLink(userId: string, customerId: string, invoiceId?: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, active: true, deletedAt: null }, select: { role: true } });
  if (!user) return null;
  if (await hasEffectivePermission(userId, "finance.view", user.role)) return invoiceId ? "/finance/invoices/" + invoiceId : "/finance";
  const scope = await getCustomerScopeWhere({ userId, role: user.role });
  if (!await prisma.customer.findFirst({ where: { AND: [{ id: customerId }, scope] }, select: { id: true } })) return null;
  return "/customers/" + customerId;
}

/** Called only after receivable confirmation commits, never for drafts or repeated confirmations. */
export async function notifyInvoicePublished(invoiceId: string, actorId: string) {
  try {
    const invoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { number: true, customerId: true, customer: { select: { name: true, managerId: true, assigneeId: true } } } });
    if (!invoice) return;
    for (const uid of new Set([invoice.customer.managerId, invoice.customer.assigneeId])) {
      if (!uid || uid === actorId) continue;
      const link = await invoiceNotificationLink(uid, invoice.customerId, invoiceId);
      if (!link) continue;
      await NotificationService.emit({ type: "INVOICE_PUBLISHED", title: "Hóa đơn đã xác nhận công nợ", body: `${invoice.number} — ${invoice.customer.name}`, recipientIds: [uid], link, entityType: "Invoice", entityId: invoiceId, dedupeKey: `invoice:confirmed:${invoiceId}` });
    }
  } catch (error) { console.error("[notifications] Không thể thông báo xác nhận hóa đơn", error); }
}
