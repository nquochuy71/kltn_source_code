"use server";

import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { revalidatePath, unstable_noStore as noStore } from "next/cache";
import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { hasEffectivePermission, invalidateRbacCache, willCauseSupervisorCycle } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { z } from "zod";

// ─── ZOD SCHEMAS ─────────────────────────────────────────────────────────────

const CreateUserSchema = z.object({
  name: z.string().min(2, "Họ và tên tối thiểu 2 ký tự"),
  email: z.string().email("Email không đúng định dạng"),
  password: z.string().min(6, "Mật khẩu tối thiểu 6 ký tự"),
  role: z.nativeEnum(Role),
  departmentId: z.string().optional().nullable(),
  positionId: z.string().optional().nullable(),
  supervisorId: z.string().optional().nullable(),
  active: z.boolean().default(true),

  // Hồ sơ nhân viên (EmployeeProfile)
  code: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  idNumber: z.string().optional().nullable(),
  birthday: z.string().optional().nullable(),
  hireDate: z.string().optional().nullable(),
  contractType: z.string().optional().nullable(),
  employmentType: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
});

const UpdateUserSchema = z.object({
  id: z.string().min(1, "Thiếu ID người dùng"),
  name: z.string().min(2, "Họ và tên tối thiểu 2 ký tự"),
  email: z.string().email("Email không đúng định dạng"),
  role: z.nativeEnum(Role),
  departmentId: z.string().optional().nullable(),
  positionId: z.string().optional().nullable(),
  supervisorId: z.string().optional().nullable(),
  active: z.boolean(),

  // Hồ sơ nhân viên (EmployeeProfile)
  code: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  idNumber: z.string().optional().nullable(),
  birthday: z.string().optional().nullable(),
  hireDate: z.string().optional().nullable(),
  contractType: z.string().optional().nullable(),
  employmentType: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
});

export type CreateUserInput = z.infer<typeof CreateUserSchema>;
export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;

export type AdminUserItem = {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  createdAt: Date;
  departmentId: string | null;
  departmentName: string | null;
  positionId: string | null;
  positionName: string | null;
  supervisorId: string | null;
  supervisorName: string | null;
  profile: {
    id: string;
    code: string | null;
    phone: string | null;
    idNumber: string | null;
    birthday: string | null;
    hireDate: string | null;
    contractType: string | null;
    employmentType: string | null;
    address: string | null;
    avatarKey?: string | null;
  } | null;
};

// ─── AUTH HELPER ─────────────────────────────────────────────────────────────

async function assertCanManageUsers() {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Vui lòng đăng nhập để thực hiện thao tác");
  }
  const actor = await prisma.user.findFirst({
    where: { id: session.user.id, active: true, deletedAt: null },
    select: { id: true, role: true },
  });
  if (!actor) throw new Error("Tài khoản không còn hoạt động");

  const isCEO = actor.role === "CEO";
  const hasPerm =
    isCEO ||
    (await hasEffectivePermission(actor.id, "admin.view", actor.role)) ||
    (await hasEffectivePermission(actor.id, "admin.permissions", actor.role)) ||
    (await hasEffectivePermission(actor.id, "hr.view", actor.role));

  if (!hasPerm) {
    throw new Error("Bạn không có quyền quản trị người dùng");
  }
  return actor;
}

async function canManagePermissionGroups(userId: string, primaryRole: Role) {
  return primaryRole === "CEO" || hasEffectivePermission(userId, "settings.roles", primaryRole);
}

// ─── ACTIONS ─────────────────────────────────────────────────────────────────

/**
 * Lấy danh sách toàn bộ nhân sự cùng các tùy chọn cơ cấu tổ chức
 */
export async function getUsersAdminAction() {
  noStore();
  await assertCanManageUsers();

  try {
    const [users, departments, positions] = await Promise.all([
      prisma.user.findMany({
        where: { deletedAt: null },
        include: {
          department: { select: { id: true, name: true } },
          position: { select: { id: true, name: true } },
          supervisor: { select: { id: true, name: true } },
          employeeProfile: true,
        },
        orderBy: [{ role: "asc" }, { createdAt: "desc" }],
      }),
      prisma.department.findMany({
        select: { id: true, name: true, code: true },
        orderBy: { name: "asc" },
      }),
      prisma.position.findMany({
        select: { id: true, name: true, code: true, departmentId: true },
        orderBy: { name: "asc" },
      }),
    ]);

    const formattedUsers: AdminUserItem[] = users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      active: u.active,
      createdAt: u.createdAt,
      departmentId: u.departmentId,
      departmentName: u.department?.name ?? null,
      positionId: u.positionId,
      positionName: u.position?.name ?? null,
      supervisorId: u.supervisorId ?? null,
      supervisorName: u.supervisor?.name ?? null,
      profile: u.employeeProfile
        ? {
            id: u.employeeProfile.id,
            code: u.employeeProfile.code,
            phone: u.employeeProfile.phone,
            idNumber: u.employeeProfile.idNumber,
            birthday: u.employeeProfile.birthday
              ? u.employeeProfile.birthday.toISOString().split("T")[0]
              : null,
            hireDate: u.employeeProfile.hireDate
              ? u.employeeProfile.hireDate.toISOString().split("T")[0]
              : null,
            contractType: u.employeeProfile.contractType,
            employmentType: u.employeeProfile.employmentType,
            address: u.employeeProfile.address,
            avatarKey: u.employeeProfile.avatarKey,
          }
        : null,
    }));

    return {
      success: true,
      data: {
        users: formattedUsers,
        departments,
        positions,
      },
    };
  } catch (error) {
    console.error("Lỗi getUsersAdminAction:", error);
    return {
      success: false,
      error: "Không thể nạp danh sách nhân sự",
      data: { users: [], departments: [], positions: [] },
    };
  }
}

/**
 * Tải danh mục tối thiểu để mở form tạo nhân viên ngay tại màn hình đang sử dụng.
 */
export async function getEmployeeCreationOptionsAction() {
  noStore();
  try {
    const actor = await assertCanManageUsers();
    if (!(await canManagePermissionGroups(actor.id, actor.role))) {
      return { success: false as const, error: "Bạn cần quyền quản lý nhóm để tạo tài khoản và gán nhóm quyền chính." };
    }
    const [users, departments, positions] = await Promise.all([
      prisma.user.findMany({
        where: { active: true, deletedAt: null },
        select: { id: true, name: true, email: true, role: true },
        orderBy: { name: "asc" },
      }),
      prisma.department.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
      prisma.position.findMany({ select: { id: true, name: true, code: true, departmentId: true }, orderBy: { name: "asc" } }),
    ]);
    return { success: true as const, data: { users, departments, positions } };
  } catch (error) {
    return { success: false as const, error: error instanceof Error ? error.message : "Không thể tải biểu mẫu thêm nhân viên." };
  }
}

/** Thêm tài khoản đăng nhập và hồ sơ nhân viên trong cùng giao dịch. */
export async function createUserAction(rawInput: CreateUserInput) {
  const actor = await assertCanManageUsers();
  const parsed = CreateUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" };
  }

  const data = parsed.data;

  try {
    if (!(await canManagePermissionGroups(actor.id, actor.role))) {
      return { success: false, error: "Bạn cần quyền quản lý nhóm để tạo tài khoản và gán nhóm quyền chính." };
    }
    if (data.role === "CEO" && actor.role !== "CEO") {
      return { success: false, error: "Chỉ CEO mới có thể tạo thêm tài khoản thuộc nhóm CEO." };
    }
    // 1. Kiểm tra trùng lặp email
    const existingEmail = await prisma.user.findUnique({
      where: { email: data.email.toLowerCase().trim() },
    });
    if (existingEmail) {
      return { success: false, error: "Email này đã được sử dụng trong hệ thống" };
    }

    // 2. Hash mật khẩu
    const passwordHash = await bcrypt.hash(data.password, 10);

    // 3. Tự sinh mã NV nếu không có
    const empCode = data.code?.trim() || `NV${new Date().getFullYear().toString().slice(-2)}${Math.floor(1000 + Math.random() * 9000)}`;

    // 4. Tạo User + EmployeeProfile trong 1 transaction
    const newUser = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: data.name.trim(),
          email: data.email.toLowerCase().trim(),
          passwordHash,
          role: data.role,
          active: data.active,
          departmentId: data.departmentId || null,
          positionId: data.positionId || null,
          supervisorId: data.supervisorId || null,
        },
      });

      await tx.employeeProfile.create({
        data: {
          userId: user.id,
          code: empCode,
          phone: data.phone?.trim() || null,
          idNumber: data.idNumber?.trim() || null,
          address: data.address?.trim() || null,
          birthday: data.birthday ? new Date(data.birthday) : null,
          hireDate: data.hireDate ? new Date(data.hireDate) : new Date(),
          contractType: data.contractType || "Chính thức",
          employmentType: data.employmentType || "Toàn thời gian",
        },
      });

      return user;
    });

    // 5. Ghi nhật ký Audit Log
    await audit({
      userId: actor.id,
      action: "user.create",
      entityType: "User",
      entityId: newUser.id,
      detail: `Tạo nhân viên mới: ${data.name} (${data.email}) - Vai trò: ${data.role}`,
    });

    revalidatePath("/admin");
    revalidatePath("/hr/nhan-vien");
    revalidatePath("/settings/org");

    return { success: true, data: { id: newUser.id } };
  } catch (error) {
    console.error("Lỗi createUserAction:", error);
    return { success: false, error: "Thêm nhân viên thất bại. Vui lòng kiểm tra lại thông tin." };
  }
}

/**
 * Cập nhật thông tin nhân viên: Tài khoản, phân quyền Role, hồ sơ
 */
export async function updateUserAction(rawInput: UpdateUserInput) {
  const actor = await assertCanManageUsers();
  const parsed = UpdateUserSchema.safeParse(rawInput);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Dữ liệu không hợp lệ" };
  }

  const data = parsed.data;

  try {
    const existing = await prisma.user.findUnique({
      where: { id: data.id },
      select: { id: true, email: true, role: true, active: true },
    });
    if (!existing) {
      return { success: false, error: "Không tìm thấy nhân viên cần cập nhật" };
    }
    if (existing.role === "CEO" && actor.role !== "CEO") {
      return { success: false, error: "Chỉ CEO mới có thể cập nhật tài khoản thuộc nhóm CEO." };
    }

    if (actor.id === data.id && existing.role !== data.role) {
      return { success: false, error: "Bạn không thể tự thay đổi nhóm quyền chính của mình." };
    }
    if (existing.role !== data.role && !(await canManagePermissionGroups(actor.id, actor.role))) {
      return { success: false, error: "Bạn không có quyền thay đổi nhóm quyền chính của tài khoản." };
    }

    // Kiểm tra trùng email nếu đổi email
    if (data.email.toLowerCase().trim() !== existing.email.toLowerCase()) {
      const emailOccupied = await prisma.user.findUnique({
        where: { email: data.email.toLowerCase().trim() },
      });
      if (emailOccupied) {
        return { success: false, error: "Email này đã được sử dụng bởi nhân viên khác" };
      }
    }

    // Chống leo thang / tước quyền CEO cuối cùng
    if (existing.role === "CEO" && (data.role !== "CEO" || (existing.active && !data.active))) {
      const otherActiveCeoCount = await prisma.user.count({
        where: { id: { not: existing.id }, role: "CEO", active: true, deletedAt: null },
      });
      if (otherActiveCeoCount === 0) {
        return { success: false, error: "Hệ thống phải duy trì ít nhất một tài khoản CEO đang hoạt động" };
      }
    }

    if (data.supervisorId) {
      if (data.supervisorId === data.id) {
        return { success: false, error: "Không thể chọn chính mình làm quản lý trực tiếp" };
      }
      const causesCycle = await willCauseSupervisorCycle(data.id, data.supervisorId);
      if (causesCycle) {
        return {
          success: false,
          error: "Không thể gán quản lý trực tiếp vì tạo ra chu trình quản lý vòng tròn (cấp dưới không thể quản lý cấp trên)",
        };
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: data.id },
        data: {
          name: data.name.trim(),
          email: data.email.toLowerCase().trim(),
          role: data.role,
          active: data.active,
          departmentId: data.departmentId || null,
          positionId: data.positionId || null,
          supervisorId: data.supervisorId || null,
        },
      });

      // User.role là nhóm quyền chính; UserRole chỉ lưu các nhóm bổ sung.
      // Xóa cả bản ghi chính cũ và chính mới để không giữ dữ liệu trùng lặp.
      await tx.userRole.deleteMany({
        where: {
          userId: data.id,
          roleCode: { in: [existing.role, data.role] },
        },
      });

      // Upsert EmployeeProfile
      await tx.employeeProfile.upsert({
        where: { userId: data.id },
        create: {
          userId: data.id,
          code: data.code?.trim() || null,
          phone: data.phone?.trim() || null,
          idNumber: data.idNumber?.trim() || null,
          address: data.address?.trim() || null,
          birthday: data.birthday ? new Date(data.birthday) : null,
          hireDate: data.hireDate ? new Date(data.hireDate) : null,
          contractType: data.contractType || "Chính thức",
          employmentType: data.employmentType || "Toàn thời gian",
        },
        update: {
          code: data.code?.trim() || null,
          phone: data.phone?.trim() || null,
          idNumber: data.idNumber?.trim() || null,
          address: data.address?.trim() || null,
          birthday: data.birthday ? new Date(data.birthday) : null,
          hireDate: data.hireDate ? new Date(data.hireDate) : null,
          contractType: data.contractType || "Chính thức",
          employmentType: data.employmentType || "Toàn thời gian",
        },
      });
    });

    await audit({
      userId: actor.id,
      action: "user.update",
      entityType: "User",
      entityId: data.id,
      detail: `Cập nhật thông tin nhân viên: ${data.name} (${data.email}) - Vai trò: ${data.role}`,
    });

    invalidateRbacCache();

    revalidatePath("/admin");
    revalidatePath("/hr/nhan-vien");
    revalidatePath("/settings/org");

    return { success: true };
  } catch (error) {
    console.error("Lỗi updateUserAction:", error);
    return { success: false, error: "Cập nhật nhân viên thất bại." };
  }
}

/**
 * Xóa mềm nhân viên (Soft Delete - bảo toàn lịch sử công việc & audit)
 */
export async function deleteUserAction(id: string) {
  const actor = await assertCanManageUsers();
  if (actor.id === id) {
    return { success: false, error: "Bạn không thể tự xóa tài khoản của chính mình" };
  }

  try {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!target) {
      return { success: false, error: "Không tìm thấy tài khoản cần xóa" };
    }
    if (target.role === "CEO" && actor.role !== "CEO") {
      return { success: false, error: "Chỉ CEO mới có thể xóa tài khoản thuộc nhóm CEO." };
    }

    if (target.role === "CEO") {
      const ceoCount = await prisma.user.count({ where: { role: "CEO", deletedAt: null } });
      if (ceoCount <= 1) {
        return { success: false, error: "Không thể xóa tài khoản Ban Giám Đốc (CEO) duy nhất" };
      }
    }

    await prisma.user.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        active: false,
      },
    });

    await audit({
      userId: actor.id,
      action: "user.delete",
      entityType: "User",
      entityId: id,
      detail: `Xóa mềm nhân viên: ${target.name} (${target.email})`,
    });

    revalidatePath("/admin");
    revalidatePath("/hr/nhan-vien");
    revalidatePath("/settings/org");

    return { success: true };
  } catch (error) {
    console.error("Lỗi deleteUserAction:", error);
    return { success: false, error: "Xóa nhân viên thất bại." };
  }
}

/**
 * Bật/tắt trạng thái hoạt động của tài khoản (Khóa / Mở khóa)
 */
export async function toggleUserActiveAction(id: string, active: boolean) {
  const actor = await assertCanManageUsers();
  if (actor.id === id && !active) {
    return { success: false, error: "Bạn không thể tự khóa tài khoản của chính mình" };
  }

  try {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!target) {
      return { success: false, error: "Không tìm thấy người dùng" };
    }
    if (target.role === "CEO" && actor.role !== "CEO") {
      return { success: false, error: "Chỉ CEO mới có thể khóa hoặc mở khóa tài khoản thuộc nhóm CEO." };
    }

    if (target.role === "CEO" && !active) {
      const ceoCount = await prisma.user.count({ where: { role: "CEO", active: true, deletedAt: null } });
      if (ceoCount <= 1) {
        return { success: false, error: "Không thể khóa tài khoản Ban Giám Đốc (CEO) duy nhất đang hoạt động" };
      }
    }

    await prisma.user.update({
      where: { id },
      data: { active },
    });

    await audit({
      userId: actor.id,
      action: "user.toggle_active",
      entityType: "User",
      entityId: id,
      detail: `${active ? "Mở khóa" : "Tạm khóa"} tài khoản nhân viên ${target.name} (${target.email})`,
    });

    revalidatePath("/admin");
    revalidatePath("/hr/nhan-vien");

    return { success: true };
  } catch (error) {
    console.error("Lỗi toggleUserActiveAction:", error);
    return { success: false, error: "Thay đổi trạng thái tài khoản thất bại" };
  }
}

/**
 * Đặt lại mật khẩu cho nhân viên
 */
export async function resetUserPasswordAction(id: string, newPassword: string) {
  const actor = await assertCanManageUsers();
  if (!newPassword || newPassword.length < 6) {
    return { success: false, error: "Mật khẩu mới phải có tối thiểu 6 ký tự" };
  }

  try {
    const target = await prisma.user.findUnique({
      where: { id },
      select: { id: true, name: true, email: true },
    });
    if (!target) {
      return { success: false, error: "Không tìm thấy nhân viên" };
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
      await tx.user.update({ where: { id }, data: { passwordHash } });
      const revoked = await tx.mobileSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: {
        userId: actor.id, action: "user.reset_password", entityType: "User", entityId: id,
        detail: JSON.stringify({ message: `Đặt lại mật khẩu cho nhân viên: ${target.name} (${target.email})`, revokedMobileSessions: revoked.count }),
      } });
    });

    return { success: true };
  } catch (error) {
    console.error("Lỗi resetUserPasswordAction:", error);
    return { success: false, error: "Đặt lại mật khẩu thất bại" };
  }
}

/**
 * Lấy thông tin tóm tắt của người dùng phục vụ cho User Profile Popover
 */
export async function getUserQuickInfoAction(identifier: { userId?: string; name?: string }) {
  try {
    if (!(await auth())?.user?.id) return null;
    const parsed = z.object({ userId: z.string().optional(), name: z.string().optional() }).safeParse(identifier);
    if (!parsed.success || (!parsed.data.userId && !parsed.data.name)) return null;

    const where: { id?: string; name?: string; deletedAt: null } = { deletedAt: null };
    if (parsed.data.userId) {
      where.id = parsed.data.userId;
    } else if (parsed.data.name) {
      where.name = parsed.data.name;
    }

    const user = await prisma.user.findFirst({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        department: { select: { name: true } },
        position: { select: { name: true } },
        employeeProfile: { select: { position: true, avatarKey: true, updatedAt: true } },
      },
    });

    if (!user) return null;

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      department: user.department?.name ?? null,
      position: user.position?.name ?? user.employeeProfile?.position ?? null,
      avatarUrl: user.employeeProfile?.avatarKey
        ? `/api/users/${encodeURIComponent(user.id)}/avatar?v=${user.employeeProfile.updatedAt.getTime()}` : null,
    };
  } catch {
    return null;
  }
}

