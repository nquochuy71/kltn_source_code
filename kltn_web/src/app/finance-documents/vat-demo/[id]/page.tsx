import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { hasEffectivePermission } from "@/lib/rbac";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hóa đơn khách hàng | KLTN", robots: { index: false, follow: false } };

export default async function VatDemoDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true, role: true, active: true, deletedAt: true } });
  if (!user?.active || user.deletedAt || !(await hasEffectivePermission(user.id, "finance.view", user.role))) notFound();
  const parsed = z.string().uuid().safeParse((await params).id);
  if (!parsed.success) notFound();
  const document = await prisma.vatDemoInvoice.findUnique({ where: { id: parsed.data }, select: { invoiceId: true, invoice: { select: { deletedAt: true, customer: { select: { deletedAt: true } } } } } });
  if (!document || document.invoice.deletedAt || document.invoice.customer.deletedAt) notFound();
  // Legacy bookmarks must not generate another VAT document. MISA is the only document source.
  redirect(`/finance/invoices/${encodeURIComponent(document.invoiceId)}#misa-invoice`);
}
