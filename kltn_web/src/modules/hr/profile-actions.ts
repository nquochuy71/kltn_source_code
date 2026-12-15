"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import {
  getPersonalProfile,
  getEmployeePublicProfile,
  updatePersonalProfile,
  changePersonalPassword,
  updatePersonalAvatar,
  type UpdateMyProfileInput,
  type ChangeMyPasswordInput,
} from "./profile-service";
export type { MyProfileData, EmployeePublicProfileData, UpdateMyProfileInput, ChangeMyPasswordInput } from "./profile-service";

const EmployeePublicProfileIdSchema = z
  .string()
  .trim()
  .min(1, "Mã nhân viên không hợp lệ.")
  .max(100, "Mã nhân viên không hợp lệ.")
  .regex(/^[A-Za-z0-9_-]+$/, "Mã nhân viên không hợp lệ.");

async function requireActiveProfileActor() {
  const actor = await getActor();
  if (!actor) throw new Error("Vui lòng đăng nhập để xem hồ sơ cá nhân.");

  const activeUser = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true },
  });
  if (!activeUser) throw new Error("Tài khoản không còn hoạt động.");
  return actor;
}

export async function getMyProfileAction() {
  try {
    const actor = await requireActiveProfileActor();
    return { success: true as const, data: await getPersonalProfile(actor.userId) };
  } catch (error) {
    console.error("getMyProfileAction error:", error);
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể tải hồ sơ cá nhân." };
  }
}

export async function getEmployeePublicProfileAction(userId: string) {
  try {
    await requireActiveProfileActor();
    const parsedId = EmployeePublicProfileIdSchema.safeParse(userId);
    if (!parsedId.success) {
      return { success: false as const, error: parsedId.error.issues[0]?.message ?? "Mã nhân viên không hợp lệ." };
    }

    return { success: true as const, data: await getEmployeePublicProfile(parsedId.data) };
  } catch (error) {
    console.error("getEmployeePublicProfileAction error:", error);
    return {
      success: false as const,
      error: error instanceof Error ? error.message : "Không thể tải hồ sơ nhân viên.",
    };
  }
}

export async function updateMyAvatarAction(formData: FormData) {
  try {
    const actor = await requireActiveProfileActor();
    const result = await updatePersonalAvatar(actor.userId, formData);
    revalidatePath("/profile");
    revalidatePath("/", "layout");
    return result;
  } catch (error) {
    console.error("updateMyAvatarAction error:", error);
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể cập nhật ảnh đại diện." };
  }
}

export async function updateMyProfileAction(rawInput: UpdateMyProfileInput) {
  try {
    const actor = await requireActiveProfileActor();
    const result = await updatePersonalProfile(actor.userId, rawInput);
    revalidatePath("/profile");
    return result;
  } catch (error) {
    console.error("updateMyProfileAction error:", error);
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể cập nhật thông tin cá nhân." };
  }
}

export async function changeMyPasswordAction(rawInput: ChangeMyPasswordInput) {
  try {
    const actor = await requireActiveProfileActor();
    const result = await changePersonalPassword(actor.userId, rawInput);
    return result;
  } catch (error) {
    console.error("changeMyPasswordAction error:", error);
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể thay đổi mật khẩu." };
  }
}
