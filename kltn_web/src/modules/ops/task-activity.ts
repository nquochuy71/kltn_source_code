import "server-only";
import { prisma } from "@/lib/db";

const labels: Record<string, string> = {
  "tasks.adhoc.create": "Khởi tạo công việc",
  "ops.startTask": "Bắt đầu", "ops.pauseTask": "Tạm dừng", "ops.resumeTask": "Tiếp tục",
  "ops.waitForDocs": "Chờ chứng từ", "ops.docsReceived": "Đã nhận chứng từ",
  "ops.markStuck": "Báo vướng mắc", "ops.resolveStuck": "Gỡ vướng", "ops.escalateStuck": "Chuyển cấp",
  "ops.completeTask": "Hoàn thành", "ops.completeTask.redo": "Hoàn thành sau làm lại",
  "ops.submitTaskForReview": "Nộp QC", "ops.approveGateTask": "Duyệt QC",
  "ops.revertTask": "Yêu cầu làm lại", "ops.toggleChecklist": "Cập nhật checklist",
  "task.assign_executor": "Đổi người thực hiện", "task.assign_all_steps": "Phân công các bước",
  "task.upload_deliverable": "Đính kèm sản phẩm", "ops.parentStatus": "Cập nhật trạng thái kỳ",
  "tasks.handoverToCustomer": "Bàn giao khách hàng",
};

export async function readTaskActivity(taskIds: string[]) {
  const rows = await prisma.taskActivityLog.findMany({
    where: { taskId: { in: taskIds } }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 100,
  });
  const actorIds = [...new Set(rows.flatMap((row) => row.actorId ? [row.actorId] : []))];
  const users = actorIds.length ? await prisma.user.findMany({
    where: { id: { in: actorIds } }, select: { id: true, name: true },
  }) : [];
  const references = rows.map((row) => {
    if (!row.detail?.startsWith("{")) return null;
    try {
      const decoded = JSON.parse(row.detail) as { deliverableIds?: string[]; note?: string | null };
      return Array.isArray(decoded.deliverableIds) ? decoded : null;
    } catch { return null; }
  });
  const ids = [...new Set(references.flatMap((entry) => entry?.deliverableIds ?? []))];
  const evidence = ids.length ? await prisma.taskDeliverable.findMany({
    where: { id: { in: ids }, taskId: { in: taskIds }, deletedAt: null },
    select: { id: true, taskId: true, title: true, attachmentId: true, url: true },
  }) : [];
  return rows.map((row, index) => ({
    id: row.id, taskId: row.taskId, title: labels[row.actionType] ?? row.actionType,
    actorName: users.find((user) => user.id === row.actorId)?.name ?? "Hệ thống",
    createdAt: row.createdAt.toISOString(),
    detail: row.detail?.startsWith("{") ? references[index]?.note ?? null : row.detail,
    files: evidence.filter((file) =>
      file.taskId === row.taskId && references[index]?.deliverableIds?.includes(file.id)),
  }));
}
