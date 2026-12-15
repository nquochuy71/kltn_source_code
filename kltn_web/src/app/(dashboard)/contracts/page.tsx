import { redirect } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { hasEffectivePermission } from "@/lib/rbac";
import { ContractList } from "@/modules/contract/ContractList";
import { contractListQuery } from "@/modules/contract/contract-list-query";
import { readSalesRecordRevision } from "@/modules/sales/record-revalidation";
import { parseListSearchParams } from "@/modules/sales/list-search-params";

export default async function ContractsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [params, revision, actor] = await Promise.all([searchParams, readSalesRecordRevision(), requireActor()]);
  if (!await hasEffectivePermission(actor.userId, "contracts.view", actor.role)) redirect("/");
  const query = parseListSearchParams(params, contractListQuery);
  return <ContractList query={query} revision={revision} />;
}
