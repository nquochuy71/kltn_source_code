import { CustomerList } from "@/modules/crm/CustomerList";
import { customerListQuery } from "@/modules/crm/customer-list-query";
import { readSalesRecordRevision } from "@/modules/sales/record-revalidation";
import { parseListSearchParams } from "@/modules/sales/list-search-params";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, revision, actor] = await Promise.all([searchParams, readSalesRecordRevision(), requireActor()]);
  if (!await hasEffectivePermission(actor.userId, "crm.view", actor.role)) redirect("/");
  const query = parseListSearchParams(params, customerListQuery);
  const detail = typeof params.detail === "string" ? params.detail : undefined;
  return <CustomerList query={query} detail={detail} revision={revision} />;
}
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { hasEffectivePermission } from "@/lib/rbac";
