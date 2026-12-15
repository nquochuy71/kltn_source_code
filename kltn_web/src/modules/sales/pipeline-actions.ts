"use server";

import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { ForbiddenError, toUserMessage } from "@/lib/errors";
import { requireLeadAccess } from "./access";
import { getAssigneesListAction, getSalesFilterAssigneesAction, getSalesLeadsAction } from "./actions";

export async function getSalesPipelineAction() {
  try {
    const actor = await getActor();
    if (!actor) throw new ForbiddenError("Vui lòng đăng nhập.");
    await requireLeadAccess(actor.userId, actor.role, "sales.view");

    const [leads, assignees, allStaff, customFieldDefinitions, catalog] = await Promise.all([
      getSalesLeadsAction(),
      getSalesFilterAssigneesAction(),
      getAssigneesListAction(),
      prisma.customFieldDefinition.findMany({
        where: { entityType: "LEAD", active: true },
        select: {
          id: true,
          entityType: true,
          fieldKey: true,
          fieldLabel: true,
          fieldType: true,
          options: true,
          isRequired: true,
          defaultValue: true,
          order: true,
          active: true,
        },
        orderBy: { order: "asc" },
      }),
      prisma.serviceCatalog.findMany({
        where: { active: true, category: { notIn: ["CNTT", "IT"] } },
        select: { id: true, code: true, name: true, category: true, basePrice: true, unit: true, serviceType: true, taxPeriodType: true },
        orderBy: [{ category: "asc" }, { name: "asc" }],
      }),
    ]);
    if (!leads.success) return { success: false as const, error: leads.error ?? "Không thể tải cơ hội bán hàng." };

    return {
      success: true as const,
      data: {
        currentUser: { id: actor.userId, role: actor.role },
        initialLeads: leads.data,
        assignees,
        allStaff,
        customFieldDefinitions,
        catalog: catalog.map((service) => ({ ...service, basePrice: Number(service.basePrice) })),
      },
    };
  } catch (error) {
    return { success: false as const, error: toUserMessage(error) };
  }
}
