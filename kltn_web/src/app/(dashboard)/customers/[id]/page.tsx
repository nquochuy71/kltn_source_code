import { notFound } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { getCustomerScopeWhere, hasEffectivePermission } from "@/lib/rbac";
import { CustomerDetail } from "@/modules/crm/CustomerDetail";
import { readSalesRecordRevision } from "@/modules/sales/record-revalidation";

export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, actor, revision] = await Promise.all([params, requireActor(), readSalesRecordRevision()]);
  if (!await hasEffectivePermission(actor.userId, "crm.view", actor.role)) notFound();
  const scope = await getCustomerScopeWhere(actor);
  const record = await prisma.customer.findFirst({ where: { AND: [{ id }, scope] }, select: { id: true } });
  if (!record) notFound();
  return <CustomerDetail id={record.id} revision={revision} />;
}
