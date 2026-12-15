"use server";

import { auth } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isDeepStrictEqual } from "node:util";
import { prisma } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { CustomFieldEntityType, CustomFieldType } from "@prisma/client";
import { z } from "zod";

const createCustomFieldSchema = z.object({
  entityType: z.nativeEnum(CustomFieldEntityType),
  fieldKey: z
    .string()
    .min(2, "Mã trường tối thiểu 2 ký tự")
    .regex(/^[a-z0-9_]+$/, "Mã trường chỉ chứa chữ cái thường, số và dấu gạch dưới (ví dụ: office_scale)"),
  fieldLabel: z.string().min(2, "Tên nhãn tối thiểu 2 ký tự"),
  fieldType: z.nativeEnum(CustomFieldType),
  options: z.string().optional(),
  isRequired: z.boolean().default(false),
  defaultValue: z.string().optional(),
  order: z.number().default(0),
  applicableCustomerTypes: z.string().optional().nullable(),
});

export async function getCustomFieldDefinitionsAction(entityType?: CustomFieldEntityType) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập", data: [] };
  }

  try {
    const definitions = await prisma.customFieldDefinition.findMany({
      where: entityType ? { entityType } : undefined,
      orderBy: [{ entityType: "asc" }, { order: "asc" }, { createdAt: "asc" }],
    });
    return { success: true, data: definitions };
  } catch (error) {
    console.error("Error fetching custom field definitions:", error);
    return { success: false, error: "Không thể lấy danh sách trường tùy biến", data: [] };
  }
}

export async function createCustomFieldDefinitionAction(formData: FormData) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }

  const raw = {
    entityType: formData.get("entityType") as CustomFieldEntityType,
    fieldKey: formData.get("fieldKey") as string,
    fieldLabel: formData.get("fieldLabel") as string,
    fieldType: formData.get("fieldType") as CustomFieldType,
    options: (formData.get("options") as string) || undefined,
    isRequired: formData.get("isRequired") === "true",
    defaultValue: (formData.get("defaultValue") as string) || undefined,
    order: formData.get("order") ? Number(formData.get("order")) : 0,
    applicableCustomerTypes: (formData.get("applicableCustomerTypes") as string) || null,
  };

  const parsed = createCustomFieldSchema.safeParse(raw);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
  }

  try {
    const existing = await prisma.customFieldDefinition.findUnique({
      where: {
        entityType_fieldKey: {
          entityType: parsed.data.entityType,
          fieldKey: parsed.data.fieldKey,
        },
      },
    });

    if (existing) {
      return { success: false, error: `Mã trường "${parsed.data.fieldKey}" đã tồn tại cho đối tượng này.` };
    }

    const userId = session.user.id;
    await prisma.$transaction(async (tx) => {
      const saved = await tx.customFieldDefinition.create({
        data: parsed.data,
      });
      await audit({
        userId, action: "settings.custom_field.create", entityType: "CustomFieldDefinition", entityId: saved.id,
        detail: { meta: { targetEntity: saved.entityType, fieldKey: saved.fieldKey, fieldLabel: saved.fieldLabel, fieldType: saved.fieldType } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/settings/custom-fields");
    return { success: true, message: "Tạo thuộc tính tùy biến thành công!" };
  } catch (error) {
    console.error("Error creating custom field definition:", error);
    return { success: false, error: "Lỗi hệ thống khi tạo thuộc tính tùy biến" };
  }
}

export async function toggleCustomFieldActiveAction(id: string, active: boolean) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }

  try {
    const userId = session.user.id;
    await prisma.$transaction(async (tx) => {
      const current = await tx.customFieldDefinition.findUniqueOrThrow({ where: { id } });
      if (current.active === active) return;
      const saved = await tx.customFieldDefinition.update({
        where: { id },
        data: { active },
      });
      await audit({
        userId, action: "settings.custom_field.toggle", entityType: "CustomFieldDefinition", entityId: saved.id,
        detail: { meta: { targetEntity: saved.entityType, fieldKey: saved.fieldKey, active: saved.active } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/settings/custom-fields");
    return { success: true, message: "Cập nhật trạng thái thành công!" };
  } catch (error) {
    console.error("Error toggling custom field active:", error);
    return { success: false, error: "Không thể cập nhật trạng thái" };
  }
}

export async function deleteCustomFieldDefinitionAction(id: string) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }

  try {
    const userId = session.user.id;
    await prisma.$transaction(async (tx) => {
      const saved = await tx.customFieldDefinition.delete({
        where: { id },
      });
      await audit({
        userId, action: "settings.custom_field.delete", entityType: "CustomFieldDefinition", entityId: saved.id,
        detail: { meta: { targetEntity: saved.entityType, fieldKey: saved.fieldKey, fieldLabel: saved.fieldLabel, fieldType: saved.fieldType } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/settings/custom-fields");
    return { success: true, message: "Đã xóa trường tùy biến thành công!" };
  } catch (error) {
    console.error("Error deleting custom field definition:", error);
    return { success: false, error: "Không thể xóa trường tùy biến" };
  }
}

const updateCustomFieldSchema = z.object({
  id: z.string(),
  fieldLabel: z.string().min(2, "Tên nhãn tối thiểu 2 ký tự"),
  fieldType: z.nativeEnum(CustomFieldType),
  options: z.string().optional().nullable(),
  isRequired: z.boolean().default(false),
  defaultValue: z.string().optional().nullable(),
  order: z.number().default(0),
  applicableCustomerTypes: z.string().optional().nullable(),
});

export async function updateCustomFieldDefinitionAction(formData: FormData) {
  const session = await auth();
  if (!session?.user) {
    return { success: false, error: "Chưa đăng nhập" };
  }

  const raw = {
    id: formData.get("id") as string,
    fieldLabel: formData.get("fieldLabel") as string,
    fieldType: formData.get("fieldType") as CustomFieldType,
    options: (formData.get("options") as string) || null,
    isRequired: formData.get("isRequired") === "true",
    defaultValue: (formData.get("defaultValue") as string) || null,
    order: formData.get("order") ? Number(formData.get("order")) : 0,
    applicableCustomerTypes: (formData.get("applicableCustomerTypes") as string) || null,
  };

  const parsed = updateCustomFieldSchema.safeParse(raw);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ" };
  }

  try {
    const userId = session.user.id;
    await prisma.$transaction(async (tx) => {
      const data = {
        fieldLabel: parsed.data.fieldLabel,
        fieldType: parsed.data.fieldType,
        options: parsed.data.options,
        isRequired: parsed.data.isRequired,
        defaultValue: parsed.data.defaultValue,
        order: parsed.data.order,
        applicableCustomerTypes: parsed.data.applicableCustomerTypes,
      };
      const current = await tx.customFieldDefinition.findUniqueOrThrow({ where: { id: parsed.data.id } });
      if ((Object.keys(data) as Array<keyof typeof data>).every((key) => data[key] === undefined || isDeepStrictEqual(current[key], data[key]))) return;
      const saved = await tx.customFieldDefinition.update({ where: { id: parsed.data.id }, data });
      await audit({
        userId, action: "settings.custom_field.update", entityType: "CustomFieldDefinition", entityId: saved.id,
        detail: { meta: { targetEntity: saved.entityType, fieldKey: saved.fieldKey, fieldLabel: saved.fieldLabel, fieldType: saved.fieldType } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/settings/custom-fields");
    return { success: true, message: "Cập nhật thuộc tính tùy biến thành công!" };
  } catch (error) {
    console.error("Error updating custom field definition:", error);
    return { success: false, error: "Lỗi hệ thống khi cập nhật thuộc tính tùy biến" };
  }
}

