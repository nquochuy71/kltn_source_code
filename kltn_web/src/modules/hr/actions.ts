"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/actor";
import { prisma } from "@/lib/db";
import { hasEffectivePermission } from "@/lib/rbac";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { getEmployeePublicProfile } from "./profile-service";

const employeeInclude = { department: true, position: true, employeeProfile: true } satisfies Prisma.UserInclude;

function employeeRecord(user: Prisma.UserGetPayload<{ include: typeof employeeInclude }>) {
  const profile = user.employeeProfile;
  return {
    id: user.id, name: user.name, email: user.email, role: user.role, active: user.active,
    department: user.department?.name || "Chưa gán", departmentId: user.departmentId,
    position: user.position?.name || profile?.position || "Chưa gán", positionId: user.positionId,
    leaveApproverId: user.leaveApproverId,
    avatarUrl: profile?.avatarKey ? `/api/users/${encodeURIComponent(user.id)}/avatar?v=${profile.updatedAt.getTime()}` : null,
    profile: profile ? {
      id: profile.id, code: profile.code || `NV-${user.id.slice(-6).toUpperCase()}`, position: profile.position || "",
      contractType: profile.contractType || "Chính thức", employmentType: profile.employmentType || "Toàn thời gian",
      hireDate: profile.hireDate?.toISOString().slice(0, 10) ?? null, birthday: profile.birthday?.toISOString().slice(0, 10) ?? null,
      idNumber: profile.idNumber || "", phone: profile.phone || "", address: profile.address || "",
      annualLeave: profile.annualLeave, leaveUsed: profile.leaveUsed, avatarKey: profile.avatarKey, updatedAt: profile.updatedAt.toISOString(),
    } : null,
  };
}

export type EmployeeProfileRecord = ReturnType<typeof employeeRecord>;
type EmployeeRelationField = "departmentId" | "positionId" | "leaveApproverId";
export type EmployeeProfileField = "code" | "idNumber" | "phone" | "birthday" | "address" | EmployeeRelationField
  | "supervisorName" | "contractType" | "employmentType" | "hireDate";
export type EmployeeProfileDetail = {
  employee: Omit<EmployeeProfileRecord, "profile" | EmployeeRelationField> & Partial<Pick<EmployeeProfileRecord, EmployeeRelationField>> & {
    supervisorName: string;
    leaveApproverName?: string;
    profile: Partial<NonNullable<EmployeeProfileRecord["profile"]>> | null;
  };
  canEdit: boolean;
  fields: Partial<Record<EmployeeProfileField, { editable: boolean }>>;
  options: Awaited<ReturnType<typeof getHrOptionsAction>>["data"];
  navigation: { hrList: boolean; allocations: boolean };
};

function employeeProfileFields(privateAccess: boolean, canEdit: boolean): EmployeeProfileDetail["fields"] {
  const publicFields: EmployeeProfileField[] = ["code", "phone", "departmentId", "positionId", "supervisorName", "contractType", "employmentType", "hireDate"];
  const privateFields: EmployeeProfileField[] = ["idNumber", "birthday", "address", "leaveApproverId"];
  return Object.fromEntries([...publicFields, ...(privateAccess ? privateFields : [])]
    .map(field => [field, { editable: canEdit && field !== "supervisorName" }]));
}

const EmployeeProfileSchema = z.object({
  userId: z.string().min(1, "Vui lòng chọn nhân viên"),
  code: z.string().optional(),
  position: z.string().optional(),
  contractType: z.string().optional(),
  employmentType: z.string().optional(),
  hireDate: z.string().optional().nullable(),
  idNumber: z.string().optional().nullable(),
  birthday: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  positionId: z.string().optional().nullable(),
  leaveApproverId: z.string().optional().nullable(),

  annualLeave: z.number().min(0).optional(), // Legacy clients only; allocations are managed separately.
}).strict();

export type UpsertEmployeeProfileInput = z.infer<typeof EmployeeProfileSchema>;

async function requireActiveHrActor() {
  const actor = await getActor();
  if (!actor) throw new Error("Vui lòng đăng nhập để truy cập hồ sơ nhân sự.");

  const activeUser = await prisma.user.findFirst({
    where: { id: actor.userId, active: true, deletedAt: null },
    select: { id: true },
  });
  if (!activeUser) throw new Error("Tài khoản không còn hoạt động.");
  return actor;
}

async function requireHrViewer() {
  const actor = await requireActiveHrActor();
  const allowed =
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "hr.view", actor.role));
  if (!allowed) throw new Error("Bạn không có quyền xem hồ sơ nhân sự.");
  return actor;
}

async function requireHrProfileManager() {
  const actor = await requireHrViewer();
  const allowed =
    actor.roles.includes("CEO") ||
    (await hasEffectivePermission(actor.userId, "hr.configure", actor.role));
  if (!allowed) throw new Error("Bạn không có quyền cập nhật hồ sơ nhân sự.");
  return actor;
}

/**
 * Lấy danh sách tất cả Nhân viên kèm Hồ sơ HR DHP
 */
export async function getEmployeeProfilesAction() {
  try {
    await requireHrViewer();
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      include: employeeInclude,
      orderBy: { createdAt: "desc" },
    });

    return {
      success: true,
      data: users.map(employeeRecord),
    };
  } catch (error) {
    console.error("Lỗi getEmployeeProfilesAction:", error);
    return { success: false, error: "Khởi tạo dữ liệu Nhân sự DHP thất bại", data: [] };
  }
}

export async function getEmployeeProfileDetailAction(userId: string) {
  try {
    const actor = await requireActiveHrActor();
    const id = z.string().trim().min(1).max(191).parse(userId);
    const privateAccess = actor.roles.includes("CEO") || await hasEffectivePermission(actor.userId, "hr.view", actor.role);
    const emptyOptions: EmployeeProfileDetail["options"] = { departments: [], positions: [], leaveApprovers: [] };
    if (!privateAccess) {
      // The public query never selects private fields, even when called by hand.
      const profile = await getEmployeePublicProfile(id);
      const data: EmployeeProfileDetail = {
        employee: { id: profile.id, name: profile.name, email: profile.email, role: profile.role, active: true,
          avatarUrl: profile.avatarUrl, department: profile.departmentName, position: profile.positionName,
          supervisorName: profile.supervisorName,
          profile: { code: profile.code, contractType: profile.contractType, employmentType: profile.employmentType,
            hireDate: profile.hireDate || null, phone: profile.phone } },
        canEdit: false, fields: employeeProfileFields(false, false), options: emptyOptions,
        navigation: { hrList: false, allocations: false },
      };
      return { success: true as const, data };
    }
    const user = await prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: { ...employeeInclude, supervisor: { select: { name: true } }, leaveApprover: { select: { name: true } } },
    });
    if (!user) return { success: false as const, error: "Không tìm thấy hồ sơ nhân viên." };
    const canEdit = actor.roles.includes("CEO") || await hasEffectivePermission(actor.userId, "hr.configure", actor.role);
    const options = canEdit ? await getHrOptionsAction() : { success: true, data: emptyOptions };
    if (!options.success) return { success: false as const, error: "Không thể tải danh mục hồ sơ nhân sự. Vui lòng thử lại." };
    const data: EmployeeProfileDetail = {
      employee: { ...employeeRecord(user), supervisorName: user.supervisor?.name ?? "Chưa thiết lập", leaveApproverName: user.leaveApprover?.name ?? "Theo tuyến quản lý" },
      canEdit, fields: employeeProfileFields(true, canEdit), options: options.data,
      navigation: { hrList: true, allocations: true },
    };
    return { success: true as const, data };
  } catch (error) {
    return { success: false as const, error: error instanceof z.ZodError ? "Mã nhân viên không hợp lệ." : error instanceof Error ? error.message : "Không thể tải hồ sơ nhân viên." };
  }
}

/**
 * Cập nhật hoặc Khởi tạo Hồ sơ Nhân viên Nội bộ DHP
 */
export async function upsertEmployeeProfileAction(rawInput: UpsertEmployeeProfileInput) {
  try {
    const actor = await requireHrProfileManager();
    const validated = EmployeeProfileSchema.parse(rawInput);
    if (validated.leaveApproverId) {
      if (validated.leaveApproverId === validated.userId) throw new Error("Nhân viên không được tự duyệt đơn nghỉ phép.");
      const reviewer = await prisma.user.findFirst({ where: { id: validated.leaveApproverId, active: true, deletedAt: null }, select: { id: true, role: true } });
      if (!reviewer || !(await hasEffectivePermission(reviewer.id, "hr.leave.approve", reviewer.role)))
        throw new Error("Người duyệt được chọn không còn hoạt động hoặc không có quyền duyệt nghỉ phép.");
    }

    const profile = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findFirst({ where: { id: validated.userId, deletedAt: null }, select: { id: true } });
      if (!target) throw new Error("Không tìm thấy hồ sơ nhân viên.");
      // Keep account relations, profile fields and audit atomic when saving the page.
      await tx.user.update({
        where: { id: validated.userId },
        data: {
          departmentId: validated.departmentId || null,
          positionId: validated.positionId || null,
          ...(validated.leaveApproverId !== undefined ? { leaveApproverId: validated.leaveApproverId || null } : {}),
        },
      });

      // 2. Upsert EmployeeProfile
      const profile = await tx.employeeProfile.upsert({
        where: { userId: validated.userId },
        create: {
          userId: validated.userId,
          code: validated.code || `NV-${validated.userId.slice(-6).toUpperCase()}`,
          position: validated.position || null,
          contractType: validated.contractType || "Chính thức",
          employmentType: validated.employmentType || "Toàn thời gian",
          hireDate: validated.hireDate ? new Date(validated.hireDate) : null,
          birthday: validated.birthday ? new Date(validated.birthday) : null,
          idNumber: validated.idNumber || null,
          phone: validated.phone || null,
          address: validated.address || null,
        },
        update: {
          code: validated.code || undefined,
          position: validated.position || null,
          contractType: validated.contractType || undefined,
          employmentType: validated.employmentType || undefined,
          hireDate: validated.hireDate ? new Date(validated.hireDate) : null,
          birthday: validated.birthday ? new Date(validated.birthday) : null,
          idNumber: validated.idNumber || null,
          phone: validated.phone || null,
          address: validated.address || null,
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: actor.userId,
          action: "employee.profile.upsert",
          entityType: "EmployeeProfile",
          entityId: profile.id,
          detail: `Cập nhật hồ sơ nhân sự DHP cho User ID: ${validated.userId}`,
        },
      });
      return profile;
    });

    revalidatePath("/hr/nhan-vien");
    revalidatePath(`/hr/nhan-vien/${encodeURIComponent(validated.userId)}`);
    revalidatePath(`/profile/${encodeURIComponent(validated.userId)}`);
    revalidatePath("/profile");
    return { success: true, message: "Lưu hồ sơ nhân sự DHP thành công!", data: profile.id };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { success: false, error: "Mã nhân viên đã được sử dụng. Vui lòng chọn mã khác." };
    }
    if (error instanceof z.ZodError) return { success: false, error: "Dữ liệu hồ sơ không hợp lệ hoặc chứa trường không được phép chỉnh sửa." };
    const err = error as Error;
    console.error("Lỗi upsertEmployeeProfileAction:", err);
    return { success: false, error: err.message || "Không thể cập nhật hồ sơ nhân sự DHP" };
  }
}

/**
 * Lấy danh mục Phòng ban / Vị trí làm việc làm dropdown
 */
export async function getHrOptionsAction() {
  try {
    await requireHrViewer();
    const [departments, positions, users] = await Promise.all([
      prisma.department.findMany({ orderBy: { name: "asc" } }),
      prisma.position.findMany({ orderBy: { name: "asc" } }),
      prisma.user.findMany({ where: { active: true, deletedAt: null }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
    ]);
    const eligible = await Promise.all(users.map(async user => ({ ...user, eligible: await hasEffectivePermission(user.id, "hr.leave.approve", user.role) })));

    return {
      success: true,
      data: {
        departments: departments.map((d) => ({ id: d.id, name: d.name, code: d.code })),
        positions: positions.map((p) => ({ id: p.id, name: p.name, departmentId: p.departmentId })),
        leaveApprovers: eligible.filter(user => user.eligible).map(user => ({ id: user.id, name: user.name })),
      },
    };
  } catch (error) {
    console.error("Lỗi getHrOptionsAction:", error);
    return {
      success: false,
      data: { departments: [], positions: [], leaveApprovers: [] },
    };
  }
}
