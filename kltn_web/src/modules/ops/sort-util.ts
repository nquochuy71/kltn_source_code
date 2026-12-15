export interface SopSortableItem {
  sortOrder?: number | null;
  templateCode?: string | null;
  code?: string | null;
  dueAt?: string | Date | null;
  createdAt?: string | Date | null;
  title?: string | null;
  name?: string | null;
}

/**
 * So sánh và sắp xếp các bước công việc theo chuẩn quy trình SOP trong mỗi giai đoạn:
 * 1. Thứ tự cấu hình quy trình chuẩn (sortOrder của TaskTemplate)
 * 2. Mã quy trình (templateCode / code) theo thứ tự tự nhiên alphanumeric (ví dụ AC-1 < AC-2 < AC-10)
 * 3. Hạn chót (dueAt)
 * 4. Thời gian khởi tạo (createdAt)
 * 5. Tiêu đề / Tên bước công việc
 */
export function compareSopTasks<T extends SopSortableItem>(a: T, b: T): number {
  // 1. Thứ tự quy trình từ cấu hình TaskTemplate (sortOrder)
  const orderA = a.sortOrder != null ? a.sortOrder : 9999;
  const orderB = b.sortOrder != null ? b.sortOrder : 9999;
  if (orderA !== orderB) {
    return orderA - orderB;
  }

  // 2. Mã quy trình (templateCode hoặc code) theo thứ tự tự nhiên (ví dụ AC-1 < AC-2 < AC-10)
  const codeA = (a.templateCode || a.code || "").trim();
  const codeB = (b.templateCode || b.code || "").trim();
  if (codeA && codeB && codeA !== codeB) {
    return codeA.localeCompare(codeB, undefined, { numeric: true, sensitivity: "base" });
  }

  // 3. Hạn chót (dueAt)
  const dueA = a.dueAt ? new Date(a.dueAt).getTime() : 0;
  const dueB = b.dueAt ? new Date(b.dueAt).getTime() : 0;
  if (dueA !== dueB) {
    return dueA - dueB;
  }

  // 4. Thời gian tạo (createdAt)
  const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (createdA !== createdB) {
    return createdA - createdB;
  }

  // 5. Tiêu đề (title hoặc name)
  const titleA = (a.title || a.name || "").trim();
  const titleB = (b.title || b.name || "").trim();
  return titleA.localeCompare(titleB);
}
