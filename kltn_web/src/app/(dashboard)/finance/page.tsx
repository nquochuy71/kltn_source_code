import { requireActor } from "@/lib/actor";
import { requirePermission } from "@/lib/rbac";
import { resolveFinancePeriod } from "@/modules/finance/report-period";
import { FinanceSummary } from "./components/FinanceSummary";
import { FinancePeriodFilter } from "./components/FinancePeriodFilter";
import { DunningTriggerButton } from "./components/DunningTriggerButton";
import { TabSwitcher } from "./components/TabSwitcher";

export const revalidate = 0;

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const actor = await requireActor();
  await requirePermission(actor.userId, actor.role, "finance.view");
  const period = resolveFinancePeriod((await searchParams).period);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Quản trị Tài chính
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DunningTriggerButton />
          <FinancePeriodFilter period={period} />
        </div>
      </div>

      <FinanceSummary period={period} />

      {/* Tabs Container */}
      <TabSwitcher period={period} />
    </div>
  );
}
