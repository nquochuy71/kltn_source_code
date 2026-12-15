import type { Role } from "@prisma/client";
import { ForbiddenError } from "@/lib/errors";
import { hasEffectivePermission } from "@/lib/rbac";

// Feature permissions and task ownership are separate checks. The shared task
// service still checks ownership after this current DB permission check.
export async function assertMobileTaskPermission(user: { id: string; role: Role }, mode: "read" | "work" = "work") {
  const permissions = mode === "read"
    ? ["tasks.view", "tasks.review", "tasks.stuck", "tasks.assign"]
    : ["tasks.view"];
  const granted = await Promise.all(permissions.map(permission => hasEffectivePermission(user.id, permission, user.role)));
  if (!granted.some(Boolean)) throw new ForbiddenError("Bạn không có quyền truy cập công việc này.");
  return granted[0];
}
