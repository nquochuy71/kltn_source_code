"use server";

import { audit } from "@/lib/audit";
import { prisma } from "@/lib/db";
import { auth } from "@/lib/auth";
import { revalidatePath, unstable_noStore as noStore } from "next/cache";

import { hasEffectivePermission } from "@/lib/rbac";
import type { Prisma } from "@prisma/client";

const orgPersonSelect = {
  id: true, name: true, email: true, role: true, departmentId: true, positionId: true,
  department: { select: { name: true } },
  position: { select: { name: true } },
  employeeProfile: { select: { position: true, avatarKey: true, updatedAt: true } },
} as const satisfies Prisma.UserSelect;

function orgPersonRecord(user: Prisma.UserGetPayload<{ select: typeof orgPersonSelect }>) {
  return {
    id: user.id, name: user.name, email: user.email, role: user.role,
    departmentId: user.departmentId, positionId: user.positionId,
    department: user.department?.name ?? "Chưa gán phòng ban",
    position: user.position?.name ?? user.employeeProfile?.position ?? null,
    avatarUrl: user.employeeProfile?.avatarKey
      ? `/api/users/${encodeURIComponent(user.id)}/avatar?v=${user.employeeProfile.updatedAt.getTime()}`
      : null,
  };
}

export type OrganizationPerson = ReturnType<typeof orgPersonRecord>;

async function verifyOrgPermission() {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Vui lòng đăng nhập để thực hiện thao tác này.");
  }
  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true },
  });
  const canManage = 
    dbUser && 
    (dbUser.role === "CEO" ||
     await hasEffectivePermission(session.user.id, "hr.configure", dbUser.role));

  if (!canManage) {
    throw new Error("Bạn không có quyền cấu hình cơ cấu tổ chức.");
  }
  return dbUser;
}

async function verifyCompanyPermission() {
  const session = await auth();
  if (!session?.user?.id) {
    throw new Error("Vui lòng đăng nhập để thực hiện thao tác này.");
  }
  const dbUser = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, role: true },
  });
  const canManage =
    dbUser &&
    (dbUser.role === "CEO" ||
      await hasEffectivePermission(session.user.id, "settings.theme", dbUser.role));

  if (!canManage) {
    throw new Error("Bạn không có quyền chỉnh sửa thông tin công ty.");
  }
  return dbUser;
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 1: Company Profile Actions
// ─────────────────────────────────────────────────────────────────────────────

export async function getCompanyProfileAction() {
  noStore();
  try {
    let profile = await prisma.companyProfile.findFirst();
    if (!profile) {
      profile = await prisma.companyProfile.create({
        data: {
          name: "DHP ERP/CRM",
          slogan: "Hệ thống quản trị hợp nhất",
          taxCode: "0314379237",
          address: "123 Đường Ba Tháng Hai, Quận 10, TP. Hồ Chí Minh",
          branch: "Văn phòng giao dịch TP.HCM",
          phone: "0901234567",
          email: "contact@dhpsolutions.com",
          legalRep: "NGUYỄN VĂN AN",
          legalRepTitle: "Giám Đốc",
        },
      });
    }
    return profile;
  } catch (error) {
    console.error("Error fetching company profile:", error);
    return {
      id: "",
      name: "DHP ERP/CRM",
      slogan: "Hệ thống quản trị hợp nhất",
      logoUrl: null,
      taxCode: null,
      address: null,
      branch: null,
      phone: null,
      email: null,
      legalRep: null,
      legalRepTitle: null,
    };
  }
}

export async function updateCompanyProfileAction(data: {
  name: string;
  slogan?: string | null;
  taxCode?: string | null;
  address?: string | null;
  branch?: string | null;
  phone?: string | null;
  email?: string | null;
  legalRep?: string | null;
  legalRepTitle?: string | null;
  logoUrl?: string | null;
}) {
  try {
    const actor = await verifyCompanyPermission();
    if (!data.name.trim()) {
      return { success: false, error: "Tên công ty không được để trống." };
    }

    const payload = {
      name: data.name.trim(),
      slogan: data.slogan?.trim() ?? null,
      taxCode: data.taxCode?.trim() ?? null,
      address: data.address?.trim() ?? null,
      branch: data.branch?.trim() ?? null,
      phone: data.phone?.trim() ?? null,
      email: data.email?.trim() ?? null,
      legalRep: data.legalRep?.trim() ?? null,
      legalRepTitle: data.legalRepTitle?.trim() ?? null,
      logoUrl: data.logoUrl?.trim() ?? null,
    };

    await prisma.$transaction(async (tx) => {
      const current = await tx.companyProfile.findFirst();
      const changedFields = (Object.keys(payload) as Array<keyof typeof payload>)
        .filter((field) => !current || current[field] !== payload[field]);
      if (!changedFields.length) return;
      const profile = current
        ? await tx.companyProfile.update({ where: { id: current.id }, data: payload })
        : await tx.companyProfile.create({ data: payload });
      await audit({
        action: "settings.company.update", userId: actor.id, entityType: "CompanyProfile", entityId: profile.id,
        detail: { meta: { changedFields } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/", "layout");
    revalidatePath("/settings/company");
    return { success: true, message: "Cập nhật thông tin công ty thành công!" };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 2: Department Actions
// ─────────────────────────────────────────────────────────────────────────────

export async function getDepartmentsAction() {
  noStore();
  await verifyOrgPermission();
  try {
    const departments = await prisma.department.findMany({
      include: {
        manager: { select: orgPersonSelect },
        positions: {
          orderBy: { name: "asc" },
        },
        _count: { select: { users: true } },
      },
      orderBy: { name: "asc" },
    });
    return departments.map(department => ({
      ...department,
      manager: department.manager ? orgPersonRecord(department.manager) : null,
    }));
  } catch (error) {
    console.error("Error fetching departments:", error);
    return [];
  }
}

export async function saveDepartmentAction(
  id: string | null,
  data: {
    name: string;
    code: string;
    description?: string | null;
    managerId?: string | null;
  }
) {
  try {
    const actor = await verifyOrgPermission();
    const name = data.name.trim();
    const code = data.code.trim().toUpperCase();

    if (!name || !code) {
      return { success: false, error: "Vui lòng điền Tên và Mã phòng ban." };
    }

    const payload = {
      name,
      code,
      description: data.description?.trim() ?? null,
      managerId: data.managerId || null,
    };

    await prisma.$transaction(async (tx) => {
      if (!id && await tx.department.findUnique({ where: { code } })) {
        throw new Error(`Mã phòng ban ${code} đã tồn tại.`);
      }
      const current = id ? await tx.department.findUnique({ where: { id } }) : null;
      if (current && (Object.keys(payload) as Array<keyof typeof payload>)
        .every((field) => current[field] === payload[field])) return;
      const saved = id
        ? await tx.department.update({ where: { id }, data: payload })
        : await tx.department.create({ data: payload });
      await audit({
        action: id ? "org.department.update" : "org.department.create",
        userId: actor.id, entityType: "Department", entityId: saved.id,
        detail: { meta: { name: saved.name, code: saved.code } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/settings/org");
    return { success: true, message: "Lưu phòng ban thành công!" };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}

export async function deleteDepartmentAction(id: string) {
  try {
    const actor = await verifyOrgPermission();
    await prisma.$transaction(async (tx) => {
      const userCount = await tx.user.count({ where: { departmentId: id } });
      if (userCount > 0) throw new Error(`Không thể xóa phòng ban đang có ${userCount} nhân sự trực thuộc.`);
      const removed = await tx.department.delete({ where: { id }, select: { name: true, code: true } });
      await audit({
        action: "org.department.delete", userId: actor.id, entityType: "Department", entityId: id,
        detail: { meta: removed },
      }, tx);
    }, { isolationLevel: "Serializable" });
    revalidatePath("/settings/org");
    return { success: true, message: "Xóa phòng ban thành công!" };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 3: Position Actions
// ─────────────────────────────────────────────────────────────────────────────

export async function savePositionAction(
  id: string | null,
  data: {
    name: string;
    code: string;
    departmentId: string;
  }
) {
  try {
    const actor = await verifyOrgPermission();
    const name = data.name.trim();
    const code = data.code.trim().toUpperCase();

    if (!name || !code || !data.departmentId) {
      return { success: false, error: "Vui lòng nhập Tên và Mã vị trí làm việc." };
    }

    const payload = {
      name,
      code,
      departmentId: data.departmentId,
    };

    await prisma.$transaction(async (tx) => {
      if (!id && await tx.position.findUnique({ where: { departmentId_code: { departmentId: data.departmentId, code } } })) {
        throw new Error(`Mã vị trí ${code} đã tồn tại trong phòng ban này.`);
      }
      const current = id ? await tx.position.findUnique({ where: { id } }) : null;
      if (current && (Object.keys(payload) as Array<keyof typeof payload>)
        .every((field) => current[field] === payload[field])) return;
      const saved = id
        ? await tx.position.update({ where: { id }, data: payload })
        : await tx.position.create({ data: payload });
      await audit({
        action: id ? "org.position.update" : "org.position.create",
        userId: actor.id, entityType: "Position", entityId: saved.id,
        detail: { meta: { name: saved.name, code: saved.code } },
      }, tx);
    }, { isolationLevel: "Serializable" });

    revalidatePath("/settings/org");
    return { success: true, message: "Lưu vị trí làm việc thành công!" };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}

export async function deletePositionAction(id: string) {
  try {
    const actor = await verifyOrgPermission();
    await prisma.$transaction(async (tx) => {
      const userCount = await tx.user.count({ where: { positionId: id } });
      if (userCount > 0) throw new Error(`Không thể xóa vị trí đang có ${userCount} nhân sự đảm nhiệm.`);
      const removed = await tx.position.delete({ where: { id }, select: { name: true, code: true } });
      await audit({
        action: "org.position.delete", userId: actor.id, entityType: "Position", entityId: id,
        detail: { meta: removed },
      }, tx);
    }, { isolationLevel: "Serializable" });
    revalidatePath("/settings/org");
    return { success: true, message: "Xóa vị trí thành công!" };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION 4: Organization Employees
// ─────────────────────────────────────────────────────────────────────────────

export async function getEmployeesAction() {
  noStore();
  await verifyOrgPermission();
  try {
    const employees = await prisma.user.findMany({
      where: { deletedAt: null },
      select: orgPersonSelect,
      orderBy: { name: "asc" },
    });
    return employees.map(orgPersonRecord);
  } catch (error) {
    console.error("Error fetching employees:", error);
    return [];
  }
}

