import { requireActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { getGateConfig } from "@/modules/ops/service";
import { listServiceCatalog, listTaskCategoriesForSelect } from "@/modules/services/service";
import { hasEffectivePermission } from "@/lib/rbac";
import { redirect } from "next/navigation";
import ServiceCatalogConfigurator from "./ServiceCatalogConfigurator";

export const revalidate = 0;

export default async function SettingsServicesPage() {
  const actor = await requireActor();
  const canConfigure =
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "services.manage", actor.role));
  if (!canConfigure) redirect("/");
  
  const [services, categories, allStages, allTemplates, gateCfg] = await Promise.all([
    listServiceCatalog(actor),
    listTaskCategoriesForSelect(),
    prisma.taskStage.findMany({
      orderBy: { order: "asc" },
    }),
    prisma.taskTemplate.findMany({
      orderBy: { sortOrder: "asc" },
    }),
    getGateConfig(),
  ]);

  return (
    <ServiceCatalogConfigurator
      initialServices={services.map(s => ({
        ...s,
        disabledStageIds: s.disabledStageIds ?? [],
        disabledTemplateIds: s.disabledTemplateIds ?? [],
      }))}
      taskCategories={categories}
      allStages={allStages.map((s) => ({
        id: s.id,
        name: s.name,
        order: s.order,
        active: s.active,
        categoryId: s.categoryId,
      }))}
      allTemplates={allTemplates.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        groupCode: t.groupCode,
        stageId: t.stageId,
        categoryId: t.categoryId,
        isRequiredDefault: t.isRequiredDefault,
        isGate: t.isGate,
        requiresReview: t.requiresReview,
        benchmarkHours: t.benchmarkHours,
        appliesWhen: t.appliesWhen,
        sortOrder: t.sortOrder,
        active: t.active,
      }))}
      gateConfig={gateCfg}
    />
  );
}
