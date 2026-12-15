import { notFound } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, hasEffectivePermission } from "@/lib/rbac";
import { ContractDetail } from "@/modules/contract/ContractDetail";
import { warmUpDocxToPdf } from "@/lib/docx-to-pdf";
import { readSalesRecordRevision } from "@/modules/sales/record-revalidation";

export default async function ContractDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, actor, revision] = await Promise.all([params, requireActor(), readSalesRecordRevision()]);
  if (!await hasEffectivePermission(actor.userId, "contracts.view", actor.role)) notFound();
  const scope = await getCustomerScopeWhere(actor);
  const record = await prisma.contract.findFirst({ where: { id, deletedAt: null, customer: scope }, select: { id: true } });
  if (!record) notFound();
  warmUpDocxToPdf(); // mở sẵn Word nền để lần dựng PDF đầu tiên không phải chờ khởi động
  return <ContractDetail id={record.id} revision={revision} />;
}
