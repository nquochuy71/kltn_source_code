import { getActor } from "@/lib/actor";
import { redirect } from "next/navigation";
import { dashboardService } from "@/modules/dashboard/dashboard-service";
import { DashboardHub } from "@/modules/dashboard/components/DashboardHub";
import { buildAiAccessContext } from "@/modules/ai/permissions";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bảng điều khiển động | DHP ERP/CRM",
  description: "Trực quan hóa số liệu và báo cáo động thông minh sinh bởi Trợ lý AI",
};

export default async function DashboardsPage() {
  const actor = await getActor();
  if (!actor) redirect("/login");

  const access = await buildAiAccessContext(actor);
  const dashboards = await dashboardService.getPublishedDashboards(access);

  return <DashboardHub initialDashboards={dashboards} />;
}
