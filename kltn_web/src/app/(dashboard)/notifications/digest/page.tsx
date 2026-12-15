import { overdueInvoiceDigestWhere } from "@/modules/finance/invoice-query";
import Link from "next/link";
import { requireActor } from "@/lib/actor";
import { requirePermission } from "@/lib/rbac";
import { prisma } from "@/lib/db";
export default async function DigestPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const actor = await requireActor();
  const { kind } = await searchParams;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  if (kind === "invoices") {
    await requirePermission(actor.userId, actor.role, "finance.view");
    const where = await overdueInvoiceDigestWhere({ userId: actor.userId, role: actor.role, permissions: new Set(["finance.view"]) }, new Date(`${day}T00:00:00+07:00`));
    const invoices = await prisma.invoice.findMany({ where, include: { customer: { select: { name: true } } }, orderBy: { dueDate: "asc" } });
    return <main className="space-y-3 p-6"><h1 className="text-2xl font-semibold">Hóa đơn quá hạn ({invoices.length})</h1>{invoices.map(i => <Link key={i.id} href={`/finance/invoices/${i.id}`} className="block rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">{i.number} — {i.customer.name} · Còn nợ {(i.amount - i.paidAmount).toLocaleString("vi-VN")} đ</Link>)}</main>;
  }
  const tasks = await prisma.task.findMany({ where: { deletedAt: null, parentTaskId: null, assigneeId: actor.userId, ...(kind === "assigned" ? {} : { dueAt: { lte: new Date(`${day}T23:59:59.999+07:00`) } }), status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] } }, orderBy: { dueAt: "asc" } });
  return <main className="space-y-3 p-6"><h1 className="text-2xl font-semibold">{kind === "assigned" ? "Công việc được giao" : "Việc tới hạn và quá hạn"} ({tasks.length})</h1>{tasks.map(t => <Link key={t.id} href={`/tasks/${t.id}`} className="block rounded-lg border border-zinc-200 p-3 text-sm dark:border-zinc-800">{t.title} · {t.dueAt?.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</Link>)}</main>;
}
