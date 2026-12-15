import "server-only";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { NotFoundError, ValidationError } from "@/lib/errors";
import type { Actor } from "@/lib/actor";
import type { ServiceCatalogInput } from "./schema";
import { requirePermission } from "@/lib/rbac";

async function requireManage(actor: Actor) {
  await requirePermission(actor.userId, actor.role, "services.manage");
}

export async function listServiceCatalog(actor: Actor) {
  const isManager = actor.role === "CEO" || actor.role === "MANAGER";
  
  const services = await prisma.serviceCatalog.findMany({
    where: isManager ? {} : { active: true },
    include: {
      taskCategory: {
        select: {
          id: true,
          name: true,
          code: true,
        },
      },
    },
    orderBy: { code: "asc" },
  });

  return services.map(s => ({
    ...s,
    basePrice: Number(s.basePrice),
    costPrice: s.costPrice ? Number(s.costPrice) : null,
  }));
}

export async function getServiceCatalogItem(actor: Actor, id: string) {
  const item = await prisma.serviceCatalog.findUnique({
    where: { id },
    include: {
      taskCategory: true,
    },
  });

  if (!item) throw new NotFoundError("Không tìm thấy dịch vụ");

  return {
    ...item,
    basePrice: Number(item.basePrice),
    costPrice: item.costPrice ? Number(item.costPrice) : null,
  };
}

export async function saveServiceCatalogItem(actor: Actor, id: string | null, input: ServiceCatalogInput) {
  await requireManage(actor);

  const data = {
    code: input.code,
    name: input.name,
    category: input.category,
    description: input.description || null,
    basePrice: BigInt(input.basePrice),
    costPrice: input.costPrice ? BigInt(input.costPrice) : null,
    unit: input.unit,
    active: input.active,
    taskCategoryId: input.taskCategoryId || null,
    serviceType: input.serviceType,
    taxPeriodType: input.taxPeriodType,
    billingCycles: input.billingCycles,
    vatPercent: input.vatPercent,
  };

  let itemId = id;

  try {
    if (id) {
      const existing = await prisma.serviceCatalog.findUnique({ where: { id } });
      if (!existing) throw new NotFoundError("Không tìm thấy dịch vụ để cập nhật");

      await prisma.serviceCatalog.update({
        where: { id },
        data,
      });
    } else {
      const existingCode = await prisma.serviceCatalog.findUnique({ where: { code: input.code } });
      if (existingCode) throw new ValidationError("Mã dịch vụ đã tồn tại trong hệ thống");

      const created = await prisma.serviceCatalog.create({
        data,
      });
      itemId = created.id;
    }
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      throw new ValidationError("Mã dịch vụ đã tồn tại");
    }
    throw e;
  }

  await audit({
    userId: actor.userId,
    action: id ? "service_catalog.update" : "service_catalog.create",
    entityType: "ServiceCatalog",
    entityId: itemId!,
    detail: JSON.stringify({ code: input.code, name: input.name }),
  });

  return itemId!;
}

export async function deleteServiceCatalogItem(actor: Actor, id: string) {
  await requireManage(actor);

  const existing = await prisma.serviceCatalog.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Không tìm thấy dịch vụ");

  await prisma.serviceCatalog.delete({
    where: { id },
  });

  await audit({
    userId: actor.userId,
    action: "service_catalog.delete",
    entityType: "ServiceCatalog",
    entityId: id,
    detail: JSON.stringify({ code: existing.code, name: existing.name }),
  });

  return true;
}

export async function setServiceCatalogActive(actor: Actor, id: string, active: boolean) {
  await requireManage(actor);

  const existing = await prisma.serviceCatalog.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Không tìm thấy dịch vụ");

  await prisma.serviceCatalog.update({
    where: { id },
    data: { active },
  });

  await audit({
    userId: actor.userId,
    action: "service_catalog.active",
    entityType: "ServiceCatalog",
    entityId: id,
    detail: active ? "Bật hoạt động" : "Tắt hoạt động",
  });

  return true;
}

export async function listTaskCategoriesForSelect() {
  // Anyone authenticated can query task categories for select
  return prisma.taskCategory.findMany({
    where: { active: true },
    select: {
      id: true,
      name: true,
      code: true,
    },
    orderBy: { order: "asc" },
  });
}

/**
 * Toggle một Stage bật/tắt cho dịch vụ cụ thể
 * - disabled=true  → thêm stageId vào disabledStageIds
 * - disabled=false → bỏ stageId ra khỏi disabledStageIds
 */
export async function toggleServiceStage(actor: Actor, serviceId: string, stageId: string, disabled: boolean) {
  await requireManage(actor);

  await prisma.$transaction(async (tx) => {
    const item = await tx.serviceCatalog.findUnique({ where: { id: serviceId } });
    if (!item) throw new NotFoundError("Không tìm thấy dịch vụ");
    const current = item.disabledStageIds ?? [];
    if (current.includes(stageId) === disabled) return;
    const updated = disabled ? [...current, stageId] : current.filter((id) => id !== stageId);
    await tx.serviceCatalog.update({ where: { id: serviceId }, data: { disabledStageIds: updated } });
    await audit({
      userId: actor.userId, action: "service_catalog.stage.toggle", entityType: "ServiceCatalog", entityId: serviceId,
      detail: { meta: { stageId, enabled: !disabled } },
    }, tx);
  }, { isolationLevel: "Serializable" });

  return true;
}

/**
 * Toggle một Template (đầu việc) bật/tắt cho dịch vụ cụ thể
 */
export async function toggleServiceTemplate(actor: Actor, serviceId: string, templateId: string, disabled: boolean) {
  await requireManage(actor);

  await prisma.$transaction(async (tx) => {
    const item = await tx.serviceCatalog.findUnique({ where: { id: serviceId } });
    if (!item) throw new NotFoundError("Không tìm thấy dịch vụ");
    const current = item.disabledTemplateIds ?? [];
    if (current.includes(templateId) === disabled) return;
    const updated = disabled ? [...current, templateId] : current.filter((id) => id !== templateId);
    await tx.serviceCatalog.update({ where: { id: serviceId }, data: { disabledTemplateIds: updated } });
    await audit({
      userId: actor.userId, action: "service_catalog.template.toggle", entityType: "ServiceCatalog", entityId: serviceId,
      detail: { meta: { templateId, enabled: !disabled } },
    }, tx);
  }, { isolationLevel: "Serializable" });

  return true;
}
