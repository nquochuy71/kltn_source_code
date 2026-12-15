import "server-only";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { z } from "zod";
import { homNayIso, ngayHopLe } from "@/lib/date-vn";
import { prisma } from "@/lib/db";
import { deleteFile, loadFile, saveFile } from "@/lib/storage";
import {
  AVATAR_MAX_SIZE_BYTES,
  AVATAR_MAX_SIZE_LABEL,
  isAllowedAvatarMimeType,
} from "@/modules/hr/profile-avatar-constants";

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return Boolean(match && ngayHopLe(Number(match[1]), Number(match[2]), Number(match[3])));
}

const UpdateMyProfileSchema = z.object({
  phone: z
    .string()
    .trim()
    .max(20, "Số điện thoại không được vượt quá 20 ký tự.")
    .refine(
      (value) => value === "" || /^[0-9+().\s-]{8,20}$/.test(value),
      "Số điện thoại không đúng định dạng.",
    ),
  birthday: z
    .string()
    .trim()
    .refine(
      (value) => value === "" || isValidIsoDate(value),
      "Ngày sinh không đúng định dạng.",
    )
    .refine((value) => value === "" || value <= homNayIso(), "Ngày sinh không thể ở tương lai."),
  address: z.string().trim().max(500, "Địa chỉ không được vượt quá 500 ký tự."),
});

const ChangeMyPasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại.").max(128),
    newPassword: z.string().min(8, "Mật khẩu mới phải có ít nhất 8 ký tự.").max(128),
    confirmPassword: z.string().min(1, "Vui lòng xác nhận mật khẩu mới.").max(128),
  })
  .superRefine((value, context) => {
    if (value.newPassword !== value.confirmPassword) {
      context.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "Mật khẩu xác nhận không khớp.",
      });
    }
    if (value.currentPassword === value.newPassword) {
      context.addIssue({
        code: "custom",
        path: ["newPassword"],
        message: "Mật khẩu mới phải khác mật khẩu hiện tại.",
      });
    }
  });

export type UpdateMyProfileInput = z.infer<typeof UpdateMyProfileSchema>;
export type ChangeMyPasswordInput = z.infer<typeof ChangeMyPasswordSchema>;

export type MyProfileData = {
  id: string;
  name: string;
  email: string;
  role: Role;
  departmentName: string;
  positionName: string;
  supervisorName: string;
  leaveApproverName: string;
  code: string;
  contractType: string;
  employmentType: string;
  hireDate: string;
  birthday: string;
  phone: string;
  address: string;
  annualLeave: number;
  leaveUsed: number;
  leaveRemaining: number;
  leaveYear: number | null;
  avatarUrl: string | null;
};

export type EmployeePublicProfileData = {
  id: string;
  name: string;
  email: string;
  role: Role;
  departmentName: string;
  positionName: string;
  supervisorName: string;
  code: string;
  contractType: string;
  employmentType: string;
  hireDate: string;
  phone: string;
  avatarUrl: string | null;
};

type DetectedAvatar = {
  contentType: "image/jpeg" | "image/png" | "image/webp";
  extension: "jpg" | "png" | "webp";
};

function firstZodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Dữ liệu không hợp lệ.";
}

export class ProfileInputError extends Error {
  constructor(message: string, public readonly status = 400) { super(message); }
}

export async function getEmployeePublicProfile(userId: string, avatarPath = `/api/users/${encodeURIComponent(userId)}/avatar`): Promise<EmployeePublicProfileData> {
  const user = await prisma.user.findFirst({
    where: { id: userId, active: true, deletedAt: null },
    select: {
      id: true, name: true, email: true, role: true,
      department: { select: { name: true } },
      position: { select: { name: true } },
      supervisor: { select: { name: true } },
      employeeProfile: { select: {
        code: true, position: true, contractType: true, employmentType: true,
        hireDate: true, phone: true, avatarKey: true, updatedAt: true,
      } },
    },
  });
  if (!user) throw new ProfileInputError("Không tìm thấy hồ sơ nhân viên.", 404);
  const profile = user.employeeProfile;
  return {
    id: user.id, name: user.name, email: user.email, role: user.role,
    departmentName: user.department?.name ?? "Chưa thiết lập",
    positionName: user.position?.name ?? profile?.position ?? "Chưa thiết lập",
    supervisorName: user.supervisor?.name ?? "Chưa thiết lập",
    code: profile?.code ?? `NV-${user.id.slice(-6).toUpperCase()}`,
    contractType: profile?.contractType ?? "Chưa thiết lập",
    employmentType: profile?.employmentType ?? "Chưa thiết lập",
    hireDate: profile?.hireDate?.toISOString().slice(0, 10) ?? "",
    phone: profile?.phone ?? "",
    avatarUrl: profile?.avatarKey
      ? `${avatarPath}?v=${profile.updatedAt.getTime()}`
      : null,
  };
}

export async function listEmployeePublicProfiles(currentUserId: string, search: string, page: number, limit: number) {
  const where = {
    id: { not: currentUserId }, active: true, deletedAt: null,
    ...(search ? { OR: [
      { name: { contains: search, mode: "insensitive" as const } },
      { email: { contains: search, mode: "insensitive" as const } },
      { employeeProfile: { code: { contains: search, mode: "insensitive" as const } } },
    ] } : {}),
  };
  const [users, totalItems] = await Promise.all([
    prisma.user.findMany({ where, select: {
      id: true, name: true, email: true,
      department: { select: { name: true } }, position: { select: { name: true } },
      employeeProfile: { select: { code: true, position: true } },
    }, orderBy: [{ name: "asc" }, { id: "asc" }], skip: (page - 1) * limit, take: limit }),
    prisma.user.count({ where }),
  ]);
  return {
    items: users.map(user => ({
      id: user.id, name: user.name, email: user.email,
      code: user.employeeProfile?.code ?? `NV-${user.id.slice(-6).toUpperCase()}`,
      departmentName: user.department?.name ?? "Chưa thiết lập",
      positionName: user.position?.name ?? user.employeeProfile?.position ?? "Chưa thiết lập",
    })),
    pagination: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
  };
}

export async function getPersonalProfile(userId: string, avatarPath = `/api/users/${encodeURIComponent(userId)}/avatar`) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      department: { select: { name: true } },
      position: { select: { name: true } },
      supervisor: { select: { name: true } },
      leaveApprover: { select: { name: true } },
      employeeProfile: {
        select: {
          code: true,
          position: true,
          contractType: true,
          employmentType: true,
          hireDate: true,
          birthday: true,
          phone: true,
          address: true,
          annualLeave: true,
          leaveUsed: true,
          avatarKey: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!user) throw new ProfileInputError("Không tìm thấy hồ sơ cá nhân.", 404);

  const profile = user.employeeProfile;
  const yearly = profile ? await import("./leave-balances").then(module => module.getAnnualBalances(userId)) : null;
  const data: MyProfileData = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    departmentName: user.department?.name ?? "Chưa thiết lập",
    positionName: user.position?.name ?? profile?.position ?? "Chưa thiết lập",
    supervisorName: user.supervisor?.name ?? "Chưa thiết lập",
    leaveApproverName: user.leaveApprover?.name ?? "Theo tuyến quản lý",
    code: profile?.code ?? "Chưa thiết lập",
    contractType: profile?.contractType ?? "Chưa thiết lập",
    employmentType: profile?.employmentType ?? "Chưa thiết lập",
    hireDate: profile?.hireDate?.toISOString().slice(0, 10) ?? "",
    birthday: profile?.birthday?.toISOString().slice(0, 10) ?? "",
    phone: profile?.phone ?? "",
    address: profile?.address ?? "",
    annualLeave: yearly?.balance.annualLeave ?? 0,
    leaveUsed: yearly?.balance.leaveUsed ?? 0,
    leaveRemaining: yearly?.balance.remaining ?? 0,
    leaveYear: yearly?.balance.year ?? null,
    avatarUrl: profile?.avatarKey
      ? `${avatarPath}?v=${profile.updatedAt.getTime()}`
      : null,
  };

  return data;
}

export async function updatePersonalAvatar(userId: string, formData: FormData, avatarPath = `/api/users/${encodeURIComponent(userId)}/avatar`) {
  let newStorageKey: string | null = null;
  try {
    const rawFile = formData.get("avatar");
    if (!(rawFile instanceof File) || rawFile.size === 0) {
      throw new ProfileInputError("Vui lòng chọn một ảnh đại diện.");
    }
    if (rawFile.size > AVATAR_MAX_SIZE_BYTES) {
      throw new ProfileInputError(`Ảnh đại diện không được vượt quá ${AVATAR_MAX_SIZE_LABEL}.`);
    }
    if (!isAllowedAvatarMimeType(rawFile.type)) {
      throw new ProfileInputError("Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.");
    }

    const buffer = Buffer.from(await rawFile.arrayBuffer());
    const detected = detectAvatarType(buffer);
    if (!detected || detected.contentType !== rawFile.type.toLowerCase()) {
      throw new ProfileInputError("Nội dung tệp không đúng với định dạng ảnh đã chọn.");
    }

    const stored = await saveFile(buffer, `avatar.${detected.extension}`, {
      folder: `avatars/${userId}`,
      contentType: detected.contentType,
      metadata: { userId: userId, purpose: "employee-avatar" },
    });
    newStorageKey = stored.storageKey;

    const result = await prisma.$transaction(async (tx) => {
      const currentProfile = await tx.employeeProfile.findUnique({
        where: { userId: userId },
        select: { avatarKey: true },
      });
      const profile = await tx.employeeProfile.upsert({
        where: { userId: userId },
        create: { userId: userId, avatarKey: stored.storageKey },
        update: { avatarKey: stored.storageKey },
        select: { id: true, updatedAt: true },
      });
      await tx.auditLog.create({
        data: {
          userId: userId,
          action: "employee.avatar.self_update",
          entityType: "EmployeeProfile",
          entityId: profile.id,
          detail: "Nhân viên tự cập nhật ảnh đại diện.",
        },
      });
      return { oldStorageKey: currentProfile?.avatarKey ?? null, updatedAt: profile.updatedAt };
    });
    newStorageKey = null;

    if (result.oldStorageKey && result.oldStorageKey !== stored.storageKey) {
      await Promise.allSettled([deleteFile(result.oldStorageKey)]);
    }

    return {
      success: true as const,
      message: "Đã cập nhật ảnh đại diện.",
      avatarUrl: `${avatarPath}?v=${result.updatedAt.getTime()}`,
    };
  } catch (error) {
    if (newStorageKey) await Promise.allSettled([deleteFile(newStorageKey)]);
    throw error;
  }
}

export async function updatePersonalProfile(userId: string, rawInput: unknown) {
  const parsed = UpdateMyProfileSchema.safeParse(rawInput);
  if (!parsed.success) throw new ProfileInputError(firstZodMessage(parsed.error));

  const input = parsed.data;
  const birthday = input.birthday ? new Date(`${input.birthday}T00:00:00.000Z`) : null;

  await prisma.$transaction(async (tx) => {
    const profile = await tx.employeeProfile.upsert({
      where: { userId: userId },
      create: {
        userId: userId,
        phone: input.phone || null,
        birthday,
        address: input.address || null,
      },
      update: {
        phone: input.phone || null,
        birthday,
        address: input.address || null,
      },
      select: { id: true },
    });

    await tx.auditLog.create({
      data: {
        userId: userId,
        action: "employee.profile.self_update",
        entityType: "EmployeeProfile",
        entityId: profile.id,
        detail: "Nhân viên tự cập nhật số điện thoại, ngày sinh hoặc địa chỉ.",
      },
    });
  });

  return { success: true as const, message: "Đã cập nhật thông tin cá nhân." };
}

export async function changePersonalPassword(userId: string, rawInput: unknown, currentMobileSessionId?: string) {
  const parsed = ChangeMyPasswordSchema.safeParse(rawInput);
  if (!parsed.success) throw new ProfileInputError(firstZodMessage(parsed.error));

  const input = parsed.data;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, passwordHash: true },
  });
  if (!user) throw new ProfileInputError("Không tìm thấy tài khoản.", 404);

  const currentPasswordMatches = await bcrypt.compare(input.currentPassword, user.passwordHash);
  if (!currentPasswordMatches) {
    throw new ProfileInputError("Mật khẩu hiện tại không chính xác.");
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 10);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const current = await tx.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    if (current?.passwordHash !== user.passwordHash) throw new ProfileInputError("Mật khẩu đã thay đổi. Vui lòng đăng nhập lại trước khi tiếp tục.");
    if (currentMobileSessionId) {
      const session = await tx.mobileSession.findFirst({ where: { id: currentMobileSessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } });
      if (!session) throw new ProfileInputError("Phiên đăng nhập không còn hiệu lực. Vui lòng đăng nhập lại.");
    }
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
    const revoked = await tx.mobileSession.updateMany({
      where: { userId, revokedAt: null, ...(currentMobileSessionId ? { id: { not: currentMobileSessionId } } : {}) },
      data: { revokedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        userId: userId,
        action: "user.password.self_change",
        entityType: "User",
        entityId: userId,
        detail: JSON.stringify({ message: "Người dùng tự thay đổi mật khẩu đăng nhập.", revokedMobileSessions: revoked.count }),
      },
    });
  });

  return { success: true as const, message: "Đã thay đổi mật khẩu đăng nhập." };
}

export async function getPersonalAvatar(userId: string) {
  const profile = await prisma.employeeProfile.findUnique({
    where: { userId },
    select: { avatarKey: true },
  });
  if (!profile?.avatarKey) throw new ProfileInputError("Chưa có ảnh đại diện.", 404);
  let buffer: Buffer;
  try {
    buffer = await loadFile(profile.avatarKey);
  } catch {
    throw new ProfileInputError("Không thể tải ảnh đại diện.", 404);
  }
  const detected = detectAvatarType(buffer);
  if (!detected) throw new ProfileInputError("Định dạng ảnh không được hỗ trợ.");
  return { dataUrl: `data:${detected.contentType};base64,${buffer.toString("base64")}` };
}

function detectAvatarType(buffer: Buffer): DetectedAvatar | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: "image/jpeg", extension: "jpg" };
  }
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { contentType: "image/png", extension: "png" };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { contentType: "image/webp", extension: "webp" };
  }
  return null;
}
