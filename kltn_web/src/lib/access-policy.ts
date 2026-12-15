import type { Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ForbiddenError } from "@/lib/errors";
import { getUserEffectivePermissions } from "@/lib/rbac";

export type PolicyResource =
  | "customer"
  | "task"
  | "contract"
  | "invoice"
  | "payment"
  | "employee"
  | "attendance"
  | "leave_request"
  | "remote_work_request"
  | "lead"
  | "contact"
  | "customer_onboarding"
  | "service_catalog"
  | "customer_service"
  | "contract_service_item"
  | "task_checklist"
  | "task_template"
  | "task_revert"
  | "dashboard";

export type PolicyAction = "read" | "create" | "update" | "delete";

export type PolicySubject = {
  userId: string;
  role: Role;
  permissions: ReadonlySet<string>;
};

const RESOURCE_PERMISSION_MAP: Partial<
  Record<PolicyResource, Partial<Record<PolicyAction, string>>>
> = {
  customer: {
    read: "crm.view",
    create: "crm.create",
    update: "crm.edit",
  },
  task: {
    read: "tasks.view",
    create: "tasks.create",
    update: "tasks.edit",
  },
  contract: {
    read: "contracts.view",
    create: "contracts.create",
    update: "contracts.edit",
    delete: "contracts.delete",
  },
  invoice: {
    read: "finance.view",
    create: "finance.invoice",
    update: "finance.invoice",
    delete: "finance.invoice",
  },
  payment: {
    read: "finance.view",
    create: "finance.payment",
    update: "finance.payment",
  },
  employee: {
    read: "hr.view",
    create: "hr.configure",
    update: "hr.configure",
    delete: "hr.configure",
  },
  attendance: {
    read: "hr.attendance",
  },
  leave_request: {
    read: "hr.view",
  },
  remote_work_request: {
    read: "hr.attendance",
  },
  lead: {
    read: "sales.view",
  },
  contact: {
    read: "crm.view",
  },
  customer_onboarding: {
    read: "crm.view",
  },
  service_catalog: {
    read: "sales.view",
  },
  customer_service: {
    read: "crm.view",
  },
  contract_service_item: {
    read: "contracts.view",
  },
  task_checklist: {
    read: "tasks.view",
  },
  task_template: {
    read: "tasks.view",
  },
  task_revert: {
    read: "tasks.view",
  },
  dashboard: {
    create: "ai.configure",
    update: "ai.configure",
    delete: "ai.configure",
  },
};

export async function buildPolicySubject(userId: string): Promise<PolicySubject> {
  const user = await prisma.user.findFirst({
    where: { id: userId, active: true, deletedAt: null },
    select: { id: true, role: true },
  });

  if (!user) throw new ForbiddenError("Tài khoản không còn hoạt động.");

  const permissions = await getUserEffectivePermissions(user.id, user.role);
  return {
    userId: user.id,
    role: user.role,
    permissions: new Set(permissions),
  };
}

export function getRequiredPermission(
  resource: PolicyResource,
  action: PolicyAction,
): string | null {
  return RESOURCE_PERMISSION_MAP[resource]?.[action] ?? null;
}

export function canAccessResource(
  subject: PolicySubject,
  resource: PolicyResource,
  action: PolicyAction,
): boolean {
  // Customer deletion is no longer a supported business operation, including for CEO.
  if (resource === "customer" && action === "delete") return false;
  if (subject.role === "CEO") return true;
  const permission = getRequiredPermission(resource, action);
  return Boolean(permission && subject.permissions.has(permission));
}

export function assertResourcePermission(
  subject: PolicySubject,
  resource: PolicyResource,
  action: PolicyAction,
): void {
  if (canAccessResource(subject, resource, action)) return;

  const permission = getRequiredPermission(resource, action);
  throw new ForbiddenError(
    permission
      ? `Bạn không có quyền thực hiện thao tác này (${permission}).`
      : "Thao tác này chưa được cho phép trong chính sách truy cập.",
  );
}
