import { getActor } from "@/lib/actor";
import { notFound, redirect } from "next/navigation";
import { dashboardService } from "@/modules/dashboard/dashboard-service";
import { DynamicDashboardRenderer } from "@/modules/dashboard/components/DynamicDashboardRenderer";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import type { Metadata } from "next";
import {
  ALL_TIME_PERIOD,
  getDashboardPeriodFilter,
} from "@/modules/dashboard/period-options";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ slug: string }>;
}

export const metadata: Metadata = {
  title: "Bảng điều khiển động | DHP ERP/CRM",
};

export default async function DashboardDetailPage({ params }: Props) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  const access = await buildAiAccessContext(actor);

  const { slug } = await params;
  const dashboard = await dashboardService.getDashboardBySlug(slug, access);

  if (!dashboard) {
    notFound();
  }

  const periodFilter = getDashboardPeriodFilter(dashboard.filters);
  const initialPeriod = periodFilter?.default || ALL_TIME_PERIOD;
  const initialPayload = await dashboardService.executeDashboardData(
    dashboard,
    periodFilter ? { [periodFilter.key]: initialPeriod } : {},
    access,
  );

  return (
    <div className="space-y-6">
      <DynamicDashboardRenderer
        initialPeriod={initialPeriod}
        initialPayload={initialPayload}
      />
    </div>
  );
}
