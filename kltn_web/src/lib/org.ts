/// Sơ đồ tổ chức: ai đủ tư cách "Người quản lý".
/// Quy ước (chốt bởi CEO): quản lý = người có ÍT NHẤT 2 CẤP nhân sự bên dưới —
/// tức tồn tại chuỗi X → A → B theo supervisorId / managerId (cấp dưới của X lại có cấp dưới).
export function managerEligibleIds(
  users: { id: string; supervisorId?: string | null; managerId?: string | null }[],
): Set<string> {
  const children = new Map<string, string[]>();
  for (const u of users) {
    const parentId = u.supervisorId ?? u.managerId;
    if (!parentId) continue;
    const arr = children.get(parentId) ?? children.set(parentId, []).get(parentId)!;
    arr.push(u.id);
  }
  const eligible = new Set<string>();
  for (const u of users) {
    const kids = children.get(u.id) ?? [];
    if (kids.some((c) => (children.get(c)?.length ?? 0) > 0)) eligible.add(u.id);
  }
  return eligible;
}

/// Cấp dưới TRỰC TIẾP (chỉ 1 tầng): những người có supervisorId/managerId === id. Dùng lọc "Người thực hiện"
/// theo đúng cấp dưới của Phụ trách.
export function directReports<T extends { id: string; supervisorId?: string | null; managerId?: string | null }>(
  managerId: string | null,
  users: T[],
): T[] {
  return managerId ? users.filter((u) => (u.supervisorId ?? u.managerId) === managerId) : [];
}

/// Ứng viên "Người thực hiện" của 1 công việc: CHÍNH người neo (anchor) + cấp dưới trực tiếp của họ.
/// anchor = Phụ trách (fallback Quản lý khi chưa có phụ trách).
export function executorCandidates<T extends { id: string; supervisorId?: string | null; managerId?: string | null }>(
  anchorId: string | null,
  users: T[],
): T[] {
  return anchorId ? users.filter((u) => u.id === anchorId || (u.supervisorId ?? u.managerId) === anchorId) : [];
}

/// Tập id gồm CHÍNH người đó + TẤT CẢ cấp dưới mọi tầng. Dùng để giới hạn
/// phạm vi "việc của mình và nhân viên cấp dưới". Chống vòng lặp dữ liệu.
export function orgSubtreeIds(
  rootId: string,
  users: { id: string; supervisorId?: string | null; managerId?: string | null }[],
): string[] {
  const children = new Map<string, string[]>();
  for (const u of users) {
    const parentId = u.supervisorId ?? u.managerId;
    if (!parentId) continue;
    const arr = children.get(parentId) ?? children.set(parentId, []).get(parentId)!;
    arr.push(u.id);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}
