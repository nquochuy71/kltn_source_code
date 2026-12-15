/**
 * Helper xử lý cấu trúc phân cấp nhân sự & gợi ý phân công 3 vị trí:
 * 1. Kế toán trưởng (Manager): Quản lý / Cấp trên trực tiếp / Trưởng phòng
 * 2. Kế toán viên (Assignee): Cấp dưới trực tiếp/gián tiếp của Kế toán trưởng theo sơ đồ tổ chức
 * 3. Người kiểm duyệt (Reviewer): Chính Kế toán trưởng đã chọn hoặc Cấp trên của Kế toán trưởng
 */

export type AssigneeUser = {
  id: string;
  name: string;
  email?: string | null;
  role: string;
  departmentId?: string | null;
  departmentName?: string | null;
  supervisorId?: string | null;
  supervisorName?: string | null;
  supervisorRole?: string | null;
};

/**
 * Lấy danh sách ID toàn bộ cấp dưới (hậu duệ trực tiếp + gián tiếp) của một người trong cây tổ chức.
 * Thuật toán BFS có cơ chế phát hiện chu trình (cycle-safe).
 */
export function getSubordinateIds(managerId: string, users: AssigneeUser[], maxDepth = 20): Set<string> {
  const result = new Set<string>();
  if (!managerId) return result;

  const visited = new Set<string>([managerId]);
  let currentLevelIds = [managerId];
  let depth = 0;

  // Dựng index supervisorId -> children
  const childrenMap = new Map<string, string[]>();
  for (const u of users) {
    if (u.supervisorId) {
      const list = childrenMap.get(u.supervisorId) || [];
      list.push(u.id);
      childrenMap.set(u.supervisorId, list);
    }
  }

  while (currentLevelIds.length > 0 && depth < maxDepth) {
    depth++;
    const nextLevelIds: string[] = [];

    for (const parentId of currentLevelIds) {
      const children = childrenMap.get(parentId) || [];
      for (const childId of children) {
        if (!visited.has(childId)) {
          visited.add(childId);
          result.add(childId);
          nextLevelIds.push(childId);
        }
      }
    }
    currentLevelIds = nextLevelIds;
  }

  return result;
}

/**
 * Lấy chuỗi cấp trên đi ngược từ nhân sự lên đỉnh sơ đồ tổ chức:
 * [Quản lý trực tiếp, Cấp trên của Quản lý, ..., CEO]
 */
export function getSupervisorChain(userId: string, users: AssigneeUser[], maxDepth = 20): AssigneeUser[] {
  const chain: AssigneeUser[] = [];
  if (!userId) return chain;

  const userMap = new Map<string, AssigneeUser>(users.map((u) => [u.id, u]));
  const visited = new Set<string>([userId]);
  let current = userMap.get(userId);
  let depth = 0;

  while (current?.supervisorId && depth < maxDepth) {
    depth++;
    const supId = current.supervisorId;
    if (visited.has(supId)) break; // Tránh loop

    visited.add(supId);
    const supUser = userMap.get(supId);
    if (supUser) {
      chain.push(supUser);
      current = supUser;
    } else {
      break;
    }
  }

  return chain;
}

/**
 * Kiểm tra xem assigneeId có phải là cấp dưới (trực tiếp hoặc gián tiếp) của managerId không.
 */
export function isSubordinateOf(assigneeId: string, managerId: string, users: AssigneeUser[]): boolean {
  if (!assigneeId || !managerId) return false;
  if (assigneeId === managerId) return false;
  const subordinateIds = getSubordinateIds(managerId, users);
  return subordinateIds.has(assigneeId);
}

/**
 * Tự động tìm Kế toán trưởng / Quản lý phù hợp cho một Kế toán viên:
 * Đi ngược chuỗi cấp trên (supervisor chain) để tìm người đầu tiên có vai trò MANAGER hoặc CEO.
 * Nếu không có role MANAGER/CEO trong chuỗi, trả về quản lý trực tiếp đầu tiên.
 */
export function findManagerForAssignee(assigneeId: string, users: AssigneeUser[]): AssigneeUser | null {
  if (!assigneeId) return null;
  const chain = getSupervisorChain(assigneeId, users);
  if (chain.length === 0) return null;

  // Ưu tiên người có role MANAGER trong chuỗi
  const managerInChain = chain.find((u) => u.role === "MANAGER");
  if (managerInChain) return managerInChain;

  // Sau đó đến CEO
  const ceoInChain = chain.find((u) => u.role === "CEO");
  if (ceoInChain) return ceoInChain;

  // Nếu không có role đặc biệt, lấy quản lý trực tiếp gần nhất
  return chain[0] || null;
}

/**
 * Danh sách gợi ý Kế toán trưởng (Manager):
 * - Nhóm 1: Quản lý / Ban Giám đốc (role MANAGER, CEO, ưu tiên Phòng Kế toán)
 * - Nhóm 2: Các nhân sự khác (dự phòng)
 */
export function getSuggestedManagers(users: AssigneeUser[]): {
  primary: AssigneeUser[];
  others: AssigneeUser[];
} {
  const primary: AssigneeUser[] = [];
  const others: AssigneeUser[] = [];

  for (const u of users) {
    const isManagerRole = u.role === "MANAGER" || u.role === "CEO";
    if (isManagerRole) {
      primary.push(u);
    } else {
      others.push(u);
    }
  }

  // Sắp xếp nhóm primary: Kế toán lên đầu, sau đó theo tên
  primary.sort((a, b) => {
    const isAccA = (a.departmentName || "").toLowerCase().includes("kế toán");
    const isAccB = (b.departmentName || "").toLowerCase().includes("kế toán");
    if (isAccA && !isAccB) return -1;
    if (!isAccA && isAccB) return 1;
    return a.name.localeCompare(b.name, "vi");
  });

  others.sort((a, b) => a.name.localeCompare(b.name, "vi"));

  return { primary, others };
}

/**
 * Danh sách gợi ý Kế toán viên (Assignee):
 * - Nếu đã chọn Kế toán trưởng:
 *   + Nhóm 1: Cấp dưới trực thuộc Kế toán trưởng theo sơ đồ tổ chức (subordinates)
 *   + Nhóm 2: Các nhân sự khác
 * - Nếu chưa chọn Kế toán trưởng:
 *   + Nhóm 1: Tất cả nhân viên Kế toán (role ACCOUNTANT hoặc thuộc phòng Kế toán)
 *   + Nhóm 2: Nhân sự phòng ban khác
 */
export function getSuggestedAssignees(
  managerId: string | null | undefined,
  users: AssigneeUser[]
): {
  subordinates: AssigneeUser[];
  others: AssigneeUser[];
} {
  if (managerId) {
    const subIds = getSubordinateIds(managerId, users);
    const subordinates: AssigneeUser[] = [];
    const others: AssigneeUser[] = [];

    for (const u of users) {
      if (u.id === managerId) continue; // Không liệt kê chính manager vào cấp dưới của họ
      if (subIds.has(u.id)) {
        subordinates.push(u);
      } else {
        others.push(u);
      }
    }

    subordinates.sort((a, b) => a.name.localeCompare(b.name, "vi"));
    others.sort((a, b) => a.name.localeCompare(b.name, "vi"));

    return { subordinates, others };
  }

  // Chưa chọn manager: Lọc theo chuyên môn Kế toán (không bao gồm cấp quản lý/CEO)
  const subordinates: AssigneeUser[] = [];
  const others: AssigneeUser[] = [];

  for (const u of users) {
    const isExecutive = u.role === "MANAGER" || u.role === "CEO";
    const isAcc =
      u.role === "ACCOUNTANT" ||
      (!isExecutive && (u.departmentName || "").toLowerCase().includes("kế toán"));
    if (isAcc) {
      subordinates.push(u);
    } else {
      others.push(u);
    }
  }

  subordinates.sort((a, b) => a.name.localeCompare(b.name, "vi"));
  others.sort((a, b) => a.name.localeCompare(b.name, "vi"));

  return { subordinates, others };
}

/**
 * Danh sách gợi ý Người kiểm duyệt (Reviewer):
 * - Nếu đã chọn Kế toán trưởng:
 *   + Nhóm 1: Chính Kế toán trưởng đã chọn (default khuyến nghị) + Cấp trên trong chuỗi của Kế toán trưởng (CEO, Giám đốc)
 *   + Nhóm 2: Các quản lý / nhân sự khác
 * - Nếu chưa chọn Kế toán trưởng:
 *   + Nhóm 1: Ban Quản lý & CEO
 *   + Nhóm 2: Nhân sự khác
 */
export function getSuggestedReviewers(
  managerId: string | null | undefined,
  users: AssigneeUser[]
): {
  recommended: AssigneeUser[];
  others: AssigneeUser[];
} {
  const userMap = new Map<string, AssigneeUser>(users.map((u) => [u.id, u]));

  if (managerId) {
    const managerUser = userMap.get(managerId);
    const supervisorChain = getSupervisorChain(managerId, users);

    const recommendedIds = new Set<string>();
    const recommended: AssigneeUser[] = [];

    // 1. Bản thân Kế toán trưởng
    if (managerUser) {
      recommended.push(managerUser);
      recommendedIds.add(managerUser.id);
    }

    // 2. Cấp trên của Kế toán trưởng (CEO, Board)
    for (const sup of supervisorChain) {
      if (!recommendedIds.has(sup.id)) {
        recommended.push(sup);
        recommendedIds.add(sup.id);
      }
    }

    // 3. Các Quản lý / CEO khác trong công ty
    for (const u of users) {
      if ((u.role === "MANAGER" || u.role === "CEO") && !recommendedIds.has(u.id)) {
        recommended.push(u);
        recommendedIds.add(u.id);
      }
    }

    // Nhóm còn lại
    const others = users.filter((u) => !recommendedIds.has(u.id));
    others.sort((a, b) => a.name.localeCompare(b.name, "vi"));

    return { recommended, others };
  }

  // Chưa chọn manager: Đề xuất các Manager và CEO
  const recommended: AssigneeUser[] = [];
  const others: AssigneeUser[] = [];

  for (const u of users) {
    if (u.role === "MANAGER" || u.role === "CEO") {
      recommended.push(u);
    } else {
      others.push(u);
    }
  }

  recommended.sort((a, b) => a.name.localeCompare(b.name, "vi"));
  others.sort((a, b) => a.name.localeCompare(b.name, "vi"));

  return { recommended, others };
}

/**
 * Định dạng nhãn hiển thị trực quan cho option trong select
 */
export function formatAssigneeLabel(
  user: AssigneeUser,
  highlightManager?: AssigneeUser | null
): string {
  const roleLabel =
    user.role === "CEO"
      ? "CEO"
      : user.role === "MANAGER"
      ? "Quản lý"
      : user.role === "ACCOUNTANT"
      ? "Kế toán"
      : user.role === "SALES"
      ? "Kinh doanh"
      : user.role;

  let extra = "";
  if (user.departmentName) {
    extra = ` - ${user.departmentName}`;
  }

  if (highlightManager && user.supervisorId === highlightManager.id) {
    return `${user.name} (${roleLabel} • Trực thuộc ${highlightManager.name})`;
  }

  return `${user.name} (${roleLabel}${extra})`;
}
