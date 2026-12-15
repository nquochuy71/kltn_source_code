import { randomBytes } from "node:crypto";
import type { Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEFAULT_ROLE_PERMISSIONS, normalizeStoredRolePermissions } from "../src/lib/permissions-registry";

const departments = [
  { code: "DEPT_OPS", name: "Ban Điều hành", manager: "ceo" },
  { code: "DEPT_ACC", name: "Phòng Kế toán dịch vụ", manager: "accountingManager" },
  { code: "DEPT_SALES", name: "Phòng Kinh doanh và Tư vấn thuế", manager: "salesManager" },
  { code: "DEPT_FINANCE", name: "Phòng Tài chính nội bộ", manager: "finance" },
  { code: "DEPT_ADMIN", name: "Phòng Hành chính và Nhân sự", manager: "hr" },
] as const;

type EmployeeKey = "ceo" | "accountingManager" | "senior" | "accountantOne" | "accountantTwo"
  | "salesManager" | "salesOne" | "salesTwo" | "finance" | "hr";

type EmployeeDefinition = {
  key: EmployeeKey;
  id: string;
  email: string;
  name: string;
  role: Role;
  department: (typeof departments)[number]["code"];
  position: readonly [code: string, name: string];
  supervisor: EmployeeKey | null;
  hireDate: string;
};

const employees = [
  { key: "ceo", id: "usr_ceo_admin", email: process.env.KLTN_SEED_ADMIN_EMAIL?.trim() || "ceo@kltn.example", name: "Nguyễn Văn An", role: "CEO", department: "DEPT_OPS", position: ["POS_CEO", "Tổng Giám đốc"], supervisor: null, hireDate: "2022-01-10" },
  { key: "accountingManager", id: "usr_acc_manager_1", email: "acc.manager@kltn.example", name: "Lê Hoàng Cường", role: "MANAGER", department: "DEPT_ACC", position: ["POS_ACC_MGR", "Trưởng phòng Kế toán dịch vụ"], supervisor: "ceo", hireDate: "2022-04-04" },
  { key: "senior", id: "usr_acc_senior_1a", email: "acc.senior@kltn.example", name: "Phạm Hoàng Nam", role: "ACCOUNTANT", department: "DEPT_ACC", position: ["POS_ACC_SENIOR", "Chuyên viên chính kế toán dịch vụ"], supervisor: "accountingManager", hireDate: "2023-02-06" },
  { key: "accountantOne", id: "usr_acc_staff_1a1", email: "acc.staff1@kltn.example", name: "Hoàng Quốc Việt", role: "ACCOUNTANT", department: "DEPT_ACC", position: ["POS_ACC_STAFF", "Kế toán viên dịch vụ"], supervisor: "senior", hireDate: "2024-05-06" },
  { key: "accountantTwo", id: "usr_acc_staff_1a2", email: "acc.staff2@kltn.example", name: "Mai Hồng Hạnh", role: "ACCOUNTANT", department: "DEPT_ACC", position: ["POS_ACC_STAFF", "Kế toán viên dịch vụ"], supervisor: "senior", hireDate: "2025-03-03" },
  { key: "salesManager", id: "usr_sales_manager", email: "sales.manager@kltn.example", name: "Nguyễn Bích Thủy", role: "SALES", department: "DEPT_SALES", position: ["POS_SALES_MGR", "Trưởng phòng Kinh doanh"], supervisor: "ceo", hireDate: "2022-08-08" },
  { key: "salesOne", id: "usr_sales_staff", email: "sales.staff1@kltn.example", name: "Vũ Đình Trọng", role: "SALES", department: "DEPT_SALES", position: ["POS_SALES_STAFF", "Chuyên viên kinh doanh"], supervisor: "salesManager", hireDate: "2024-07-08" },
  { key: "salesTwo", id: "usr_sales_staff_2", email: "sales.staff2@kltn.example", name: "Lý Mỹ Phương", role: "SALES", department: "DEPT_SALES", position: ["POS_SALES_STAFF", "Chuyên viên kinh doanh"], supervisor: "salesManager", hireDate: "2025-06-02" },
  { key: "finance", id: "usr_finance_staff", email: "finance@kltn.example", name: "Vũ Thanh Hà", role: "FINANCE", department: "DEPT_FINANCE", position: ["POS_FINANCE", "Phụ trách tài chính nội bộ"], supervisor: "ceo", hireDate: "2023-09-05" },
  { key: "hr", id: "usr_hr_manager", email: "hr@kltn.example", name: "Đỗ Thu Trang", role: "HR", department: "DEPT_ADMIN", position: ["POS_HR_MGR", "Trưởng phòng Nhân sự"], supervisor: "ceo", hireDate: "2023-10-02" },
] as const satisfies readonly EmployeeDefinition[];

export const seedEmployeeIds = Object.fromEntries(
  employees.map(employee => [employee.key, employee.id]),
) as Record<EmployeeKey, string>;

const roleNames: Record<Role, string> = {
  CEO: "Ban Giám đốc",
  MANAGER: "Trưởng bộ phận",
  ACCOUNTANT: "Kế toán dịch vụ",
  SALES: "Kinh doanh và CRM",
  FINANCE: "Tài chính nội bộ",
  HR: "Hành chính và Nhân sự",
};

const financeWritePermissions = ["finance.invoice", "finance.payment", "finance.dunning"];
const settingsPermissions = ["admin.view", "settings.view", "settings.theme", "settings.custom_fields", "settings.menu"];

function seedPassword(name: string, raw: string | undefined) {
  if (!raw || raw.trim().length < 8 || Buffer.byteLength(raw) > 72) {
    throw new Error(`${name} cần ít nhất 8 ký tự và tối đa 72 byte.`);
  }
  return bcrypt.hash(raw, 12);
}

export async function prepareSeedPasswords() {
  const adminPassword = process.env.KLTN_SEED_ADMIN_PASSWORD;
  const staffPassword = process.env.KLTN_SEED_STAFF_PASSWORD;
  const [admin, staff] = await Promise.all([
    seedPassword("KLTN_SEED_ADMIN_PASSWORD", adminPassword),
    seedPassword("KLTN_SEED_STAFF_PASSWORD", staffPassword || randomBytes(32).toString("base64url")),
  ]);
  return { admin, staff };
}

export async function seedEmployees(tx: Prisma.TransactionClient, passwords: Awaited<ReturnType<typeof prepareSeedPasswords>>) {
  for (const [role, name] of Object.entries(roleNames)) {
    const permissions = normalizeStoredRolePermissions(role, DEFAULT_ROLE_PERMISSIONS[role]);
    await tx.customRole.upsert({
      where: { code: role },
      update: {},
      create: { code: role, name, isSystem: true, permissions: { create: permissions.map((permission) => ({ permission })) } },
    });
  }

  const ids = seedEmployeeIds;
  const departmentIds = new Map<string, string>();
  for (const { code, name } of departments) {
    const row = await tx.department.upsert({ where: { code }, update: {}, create: { code, name } });
    departmentIds.set(code, row.id);
  }

  for (const [index, employee] of employees.entries()) {
    const departmentId = departmentIds.get(employee.department)!;
    const [code, name] = employee.position;
    const position = await tx.position.upsert({
      where: { departmentId_code: { departmentId, code } },
      update: {},
      create: { departmentId, code, name },
    });
    const supervisorId = employee.supervisor ? ids[employee.supervisor] : null;
    await tx.user.create({
      data: {
        id: employee.id,
        name: employee.name,
        email: employee.email,
        role: employee.role,
        departmentId,
        positionId: position.id,
        supervisorId,
        leaveApproverId: supervisorId,
        passwordHash: employee.key === "ceo" ? passwords.admin : passwords.staff,
        employeeProfile: { create: {
          code: `NV26${String(index + 1).padStart(3, "0")}`,
          contractType: "Chính thức",
          employmentType: "Toàn thời gian",
          hireDate: new Date(employee.hireDate),
          hasBhxh: true,
        } },
      },
    });
  }

  for (const { code, manager } of departments) {
    await tx.department.update({ where: { code }, data: { managerId: ids[manager] } });
  }

  // Separate client delivery, sales and internal receipts without modifying the global role matrix.
  const deny: Partial<Record<EmployeeKey, string[]>> = {
    accountingManager: [...financeWritePermissions, ...settingsPermissions, "sales.view_all", "crm.view_all"],
    senior: financeWritePermissions,
    accountantOne: [...financeWritePermissions, "crm.credentials", "tasks.review"],
    accountantTwo: [...financeWritePermissions, "crm.credentials", "tasks.review"],
  };
  await tx.userPermissionOverride.createMany({
    data: [
      ...Object.entries(deny).flatMap(([key, permissions]) => permissions.map((permission) => ({
        userId: ids[key as EmployeeKey], permission, effect: "DENY" as const, createdBy: ids.ceo,
      }))),
      // Trưởng phòng kinh doanh duyệt lead và đơn của nhóm theo tuyến quản lý.
      ...["sales.assign", "sales.delete", "hr.leave.approve"].map((permission) => ({
        userId: ids.salesManager, permission, effect: "ALLOW" as const, createdBy: ids.ceo,
      })),
      { userId: ids.senior, permission: "hr.leave.approve", effect: "ALLOW", createdBy: ids.ceo },
      { userId: ids.finance, permission: "crm.view_all", effect: "ALLOW", createdBy: ids.ceo },
    ],
  });

  return ids;
}

export type SeedEmployees = Awaited<ReturnType<typeof seedEmployees>>;
