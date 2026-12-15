import "server-only";
import { prisma } from "@/lib/db";
import { TaskStatus, type Prisma } from "@prisma/client";

export type Assignment = {
  managerId?: string | null;
  assigneeId?: string | null;
  executorId?: string | null;
};

/**
 * Lan truyền phân công nhân sự xuống các công việc / kỳ làm việc:
 * - managerId / assigneeId: Đổi cho các task chưa hoàn thành khớp giá trị cũ.
 * - executorId:
 *   + Đối với kỳ làm việc (parent tasks):
 *     - Nếu kỳ làm việc CHƯA BẮT ĐẦU bất kỳ đầu việc nào (không có bước con nào status != TODO hoặc startedAt != null)
 *       -> Cập nhật executorId cho kỳ làm việc (parent task) và TẤT CẢ các bước con chưa hoàn thành (status not in [DONE, SUBMITTED]).
 *     - Nếu kỳ làm việc ĐÃ BẮT ĐẦU một số bước con:
 *       -> Cập nhật parent task nếu parent.executorId đang null hoặc khớp oldA.executorId.
 *       -> Với các bước con: CHỈ cập nhật các bước chưa bắt đầu (TODO & startedAt == null) HOẶC chưa được gán người thực hiện (null) HOẶC khớp oldA.executorId.
 *   + Đối với các task độc lập (không có parent/con):
 *     - Cập nhật nếu task chưa bắt đầu HOẶC chưa được gán người thực hiện (null) HOẶC khớp oldA.executorId.
 */
export async function propagateAssignment(
  scope: Prisma.TaskWhereInput,
  oldA: Assignment,
  next: Assignment
) {
  const open: Prisma.TaskWhereInput = {
    ...scope,
    deletedAt: null,
    status: { notIn: [TaskStatus.DONE, TaskStatus.SUBMITTED, TaskStatus.DELIVERED] },
  };

  const mgrChanged =
    next.managerId !== undefined &&
    oldA.managerId !== undefined &&
    next.managerId !== oldA.managerId;
  if (mgrChanged) {
    await prisma.task.updateMany({
      where: { ...open, managerId: oldA.managerId },
      data: { managerId: next.managerId },
    });
    // Bước do quản lý thực hiện (assignee == quản lý cũ) đổi theo quản lý mới
    await prisma.task.updateMany({
      where: { ...open, assigneeId: oldA.managerId },
      data: { assigneeId: next.managerId },
    });
  }

  const assigneeChanged =
    next.assigneeId !== undefined &&
    oldA.assigneeId !== undefined &&
    next.assigneeId !== oldA.assigneeId;
  if (assigneeChanged) {
    await prisma.task.updateMany({
      where: { ...open, assigneeId: oldA.assigneeId },
      data: { assigneeId: next.assigneeId },
    });
  }

  const executorChanged =
    next.executorId !== undefined &&
    next.executorId !== oldA.executorId;
  if (executorChanged) {
    // 1. Tìm các kỳ làm việc (parent tasks) thuộc scope chưa hoàn thành
    const parentTasks = await prisma.task.findMany({
      where: {
        ...open,
        parentTaskId: null,
      },
      include: {
        children: {
          where: { deletedAt: null },
          select: { id: true, status: true, startedAt: true, executorId: true },
        },
      },
    });

    for (const parent of parentTasks) {
      const hasAnyChildStarted = parent.children.some(
        (c) => c.status !== TaskStatus.TODO || c.startedAt !== null
      );

      if (!hasAnyChildStarted) {
        // Kỳ làm việc chưa bắt đầu bất kỳ đầu việc nào:
        // Cập nhật người thực hiện cho cả kỳ làm việc (parent task) và toàn bộ các bước con chưa hoàn thành
        await prisma.task.update({
          where: { id: parent.id },
          data: { executorId: next.executorId },
        });

        await prisma.task.updateMany({
          where: {
            parentTaskId: parent.id,
            deletedAt: null,
            status: { notIn: [TaskStatus.DONE, TaskStatus.SUBMITTED, TaskStatus.DELIVERED] },
          },
          data: { executorId: next.executorId },
        });
      } else {
        // Kỳ làm việc đã có ít nhất 1 đầu việc bắt đầu làm:
        // Cập nhật parent task nếu chưa gán người thực hiện hoặc đang là người cũ
        if (
          !parent.executorId ||
          (oldA.executorId && parent.executorId === oldA.executorId)
        ) {
          await prisma.task.update({
            where: { id: parent.id },
            data: { executorId: next.executorId },
          });
        }

        // Cập nhật các bước con:
        // CHỈ đổi các bước:
        // 1. Chưa bắt đầu (status == TODO && startedAt == null) VÀ (chưa gán ai hoặc đang gán người cũ)
        // 2. HOẶC chưa được gán người thực hiện (executorId == null)
        const eligibleChildIds = parent.children
          .filter((c) => {
            const isNotDone =
              c.status !== TaskStatus.DONE && c.status !== TaskStatus.SUBMITTED;
            const notStarted = c.status === TaskStatus.TODO && !c.startedAt;
            const isUnassigned = !c.executorId;
            const isOldExecutor =
              !!oldA.executorId && c.executorId === oldA.executorId;
            return (
              isNotDone &&
              ((notStarted && (isUnassigned || isOldExecutor)) || isUnassigned)
            );
          })
          .map((c) => c.id);

        if (eligibleChildIds.length > 0) {
          await prisma.task.updateMany({
            where: { id: { in: eligibleChildIds } },
            data: { executorId: next.executorId },
          });
        }
      }
    }

    // 2. Đối với các task độc lập (không thuộc parentTask và không có children) thuộc scope
    const standaloneTasks = await prisma.task.findMany({
      where: {
        ...open,
        parentTaskId: null,
        children: { none: {} },
      },
      select: { id: true, status: true, startedAt: true, executorId: true },
    });

    const eligibleStandaloneIds = standaloneTasks
      .filter((t) => {
        const notStarted = t.status === TaskStatus.TODO && !t.startedAt;
        const isUnassigned = !t.executorId;
        const isOldExecutor =
          !!oldA.executorId && t.executorId === oldA.executorId;
        return (notStarted && (isUnassigned || isOldExecutor)) || isUnassigned;
      })
      .map((t) => t.id);

    if (eligibleStandaloneIds.length > 0) {
      await prisma.task.updateMany({
        where: { id: { in: eligibleStandaloneIds } },
        data: { executorId: next.executorId },
      });
    }
  }
}
