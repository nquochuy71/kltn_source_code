import "server-only";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/db";
import { orgSubtreeIds } from "@/lib/org";
import { canViewAllData, customerScopeWhere } from "@/lib/rbac";

/// Danh sách userId mà người dùng được phép thấy việc/KH:
///  - null  = toàn bộ firm (CHỈ CEO).
///  - mảng  = CHÍNH MÌNH + mọi cấp dưới (sơ đồ tổ chức) — dùng cho Trưởng bộ phận, chuyên viên…
export async function scopeUserIds(userId: string, role: Role): Promise<string[] | null> {
  if (canViewAllData(role)) return null;
  const users = await prisma.user.findMany({ where: { deletedAt: null }, select: { id: true, supervisorId: true } });
  return orgSubtreeIds(userId, users);
}

/// Where giới hạn TASK theo phạm vi: task có Người quản lý / phụ trách / thực hiện thuộc `ids`.
/// ids = null → không giới hạn (CEO).
/// includeChildWorker=true → job CHA chỉ vào phạm vi nếu có BƯỚC CON do người trong `ids` thực hiện
export function taskScopeWhere(ids: string[] | null, includeChildWorker = false): Prisma.TaskWhereInput {
  if (!ids) return {};
  const managerOrAssignee = [{ managerId: { in: ids } }, { assigneeId: { in: ids } }];
  if (!includeChildWorker) {
    return { OR: [...managerOrAssignee, { executorId: { in: ids } }] };
  }
  return {
    OR: [
      ...managerOrAssignee,
      { executorId: { in: ids }, children: { none: {} } },
      { children: { some: { deletedAt: null, OR: [{ executorId: { in: ids } }, { assigneeId: { in: ids } }] } } },
    ],
  };
}

/// Where giới hạn KHÁCH HÀNG theo phạm vi: KH do người trong `ids` quản lý hoặc phụ trách.
export function customerScopeFromIds(ids: string[] | null): Prisma.CustomerWhereInput | undefined {
  if (!ids) return undefined;
  return { OR: [{ managerId: { in: ids } }, { assigneeId: { in: ids } }, { executorId: { in: ids } }] };
}

export async function customerScope(userId: string, role: Role): Promise<Prisma.CustomerWhereInput> {
  return customerScopeWhere(userId, role);
}
