import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/db";
import { getGateConfig } from "@/modules/ops/service";
import { SopConfigurator } from "./SopConfigurator";
import { redirect } from "next/navigation";
import { hasEffectivePermission } from "@/lib/rbac";

export const revalidate = 0; // Live configurations

export default async function SopSettingsPage() {
  const user = await requireUser();

  const canConfigure =
    user.role === "CEO" ||
    (await hasEffectivePermission(user.id, "tasks.configure", user.role));
  if (!canConfigure) redirect("/");

  // Load all SOP structures from DB
  const [categories, stages, templates, gateCfg] = await Promise.all([
    prisma.taskCategory.findMany({
      orderBy: {
        order: "asc",
      },
    }),
    prisma.taskStage.findMany({
      orderBy: {
        order: "asc",
      },
    }),
    prisma.taskTemplate.findMany({
      orderBy: {
        sortOrder: "asc",
      },
    }),
    getGateConfig(),
  ]);

  return (
    <SopConfigurator
      categories={categories.map((c) => ({
        id: c.id,
        name: c.name,
        code: c.code,
        order: c.order,
        active: c.active,
      }))}
      stages={stages.map((s) => ({
        id: s.id,
        name: s.name,
        order: s.order,
        active: s.active,
        enforcePrevGate: s.enforcePrevGate,
        categoryId: s.categoryId,
      }))}
      templates={templates.map((t) => ({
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
