import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActor } from "@/lib/actor";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { Dashboard } from "@/modules/ops/manager-dashboard/components/Dashboard";
import { loadManagerDashboard, type ManagerDashboard } from "@/modules/ops/manager-dashboard/service";

export const revalidate = 0;

export default async function ManagerDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireActor();
  let data: ManagerDashboard;
  try {
    data = await loadManagerDashboard(actor, await searchParams);
  } catch (error) {
    if (error instanceof ForbiddenError) redirect("/work");
    if (!(error instanceof ValidationError)) throw error;
    return <section className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5">
      <h1 className="text-xl font-semibold">Giám sát công việc</h1>
      <p role="alert" className="text-sm text-red-700">{error.userMessage}</p>
      <Link href="/work/manager" className="text-sm font-semibold text-brand-700 hover:underline">Đặt lại bộ lọc</Link>
    </section>;
  }
  return <Dashboard data={data} />;
}
