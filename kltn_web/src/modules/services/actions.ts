"use server";

import { requireActor } from "@/lib/actor";
import { revalidatePath } from "next/cache";
import {
  listServiceCatalog,
  getServiceCatalogItem,
  saveServiceCatalogItem,
  deleteServiceCatalogItem,
  setServiceCatalogActive,
  listTaskCategoriesForSelect,
  toggleServiceStage,
  toggleServiceTemplate,
} from "./service";
import { serviceCatalogSchema } from "./schema";

export async function listServiceCatalogAction() {
  try {
    const actor = await requireActor();
    const data = await listServiceCatalog(actor);
    return { success: true, data };
  } catch (error) {
    console.error("Error listing service catalog:", error);
    return { success: false, error: (error as Error).message || "Không thể lấy danh mục dịch vụ" };
  }
}

export async function getServiceCatalogItemAction(id: string) {
  try {
    const actor = await requireActor();
    const data = await getServiceCatalogItem(actor, id);
    return { success: true, data };
  } catch (error) {
    console.error("Error getting service catalog item:", error);
    return { success: false, error: (error as Error).message || "Không thể lấy chi tiết dịch vụ" };
  }
}

export async function saveServiceCatalogItemAction(id: string | null, rawInput: unknown) {
  try {
    const actor = await requireActor();
    const parsed = serviceCatalogSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
    }

    const itemId = await saveServiceCatalogItem(actor, id, parsed.data);
    revalidatePath("/settings/services");
    revalidatePath("/sales/[id]", "page");
    return { success: true, data: { id: itemId } };
  } catch (error) {
    console.error("Error saving service catalog item:", error);
    return { success: false, error: (error as Error).message || "Lỗi hệ thống khi lưu dịch vụ" };
  }
}

export async function deleteServiceCatalogItemAction(id: string) {
  try {
    const actor = await requireActor();
    await deleteServiceCatalogItem(actor, id);
    revalidatePath("/settings/services");
    revalidatePath("/sales/[id]", "page");
    return { success: true, message: "Đã xóa dịch vụ thành công!" };
  } catch (error) {
    console.error("Error deleting service catalog item:", error);
    return { success: false, error: (error as Error).message || "Lỗi hệ thống khi xóa dịch vụ" };
  }
}

export async function setServiceCatalogActiveAction(id: string, active: boolean) {
  try {
    const actor = await requireActor();
    await setServiceCatalogActive(actor, id, active);
    revalidatePath("/settings/services");
    return { success: true, message: active ? "Đã bật hoạt động" : "Đã tắt hoạt động" };
  } catch (error) {
    console.error("Error setting active status:", error);
    return { success: false, error: (error as Error).message || "Lỗi hệ thống khi cập nhật trạng thái" };
  }
}

export async function listTaskCategoriesForSelectAction() {
  try {
    await requireActor();
    const data = await listTaskCategoriesForSelect();
    return { success: true, data };
  } catch (error) {
    console.error("Error listing task categories:", error);
    return { success: false, error: (error as Error).message || "Không thể tải danh sách quy trình" };
  }
}

export async function toggleServiceStageAction(serviceId: string, stageId: string, disabled: boolean) {
  try {
    const actor = await requireActor();
    await toggleServiceStage(actor, serviceId, stageId, disabled);
    revalidatePath("/settings/services");
    return { success: true };
  } catch (error) {
    console.error("Error toggling service stage:", error);
    return { success: false, error: (error as Error).message || "Lỗi khi cập nhật trạng thái giai đoạn" };
  }
}

export async function toggleServiceTemplateAction(serviceId: string, templateId: string, disabled: boolean) {
  try {
    const actor = await requireActor();
    await toggleServiceTemplate(actor, serviceId, templateId, disabled);
    revalidatePath("/settings/services");
    return { success: true };
  } catch (error) {
    console.error("Error toggling service template:", error);
    return { success: false, error: (error as Error).message || "Lỗi khi cập nhật trạng thái đầu việc" };
  }
}
