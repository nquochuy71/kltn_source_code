import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError, ForbiddenError } from "@/lib/errors";
import { executorCandidates } from "@/lib/org";
import { mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getTaskDetailFull } from "@/modules/ops/service";
import { scopeUserIds } from "@/lib/scope";
import { writeExecutorAssignment } from "@/modules/tasks/executor-assignment";
import type { Actor } from "@/lib/actor";
import { taskId, withTask } from "../request";

export const OPTIONS = mobileOptions;
type Context = { params: Promise<{ id: string }> };
async function choices(actor: Actor, id: string) {
  const detail = await getTaskDetailFull(actor, id);
  const current = await prisma.task.findUnique({
    where: { id, deletedAt: null },
    select: { id: true, status: true, startedAt: true, executorId: true, assigneeId: true, managerId: true, parentTaskId: true,
      parentTask: { select: { deletedAt: true, assigneeId: true, managerId: true, customerId: true, categoryId: true, period: true } } },
  });
  if (!current?.parentTask || current.parentTask.deletedAt || current.status !== "TODO" || detail.isLocked) {
    throw new ConflictError("Chỉ đổi người thực hiện bước Cần làm trong kỳ còn mở.");
  }
  const { parentTask } = current;
  const manager = current.managerId ?? parentTask.managerId;
  const assignee = current.assigneeId ?? parentTask.assigneeId;
  const scope = await scopeUserIds(actor.userId, actor.role);
  if (scope && ![manager, assignee].some(userId => userId && scope.includes(userId))) {
    throw new ForbiddenError("Công việc nằm ngoài phạm vi phân công.");
  }
  const customerId = detail.customerId ?? parentTask.customerId;
  const categoryId = detail.categoryId ?? parentTask.categoryId;
  const period = detail.period ?? parentTask.period;
  const periodKey = customerId && categoryId && period ? `lock:${customerId}:${categoryId}:${period}` : undefined;
  const anchor = assignee ?? manager;
  if (!anchor) return { current, periodKey, users: [] };
  const users = await prisma.user.findMany({ where: { active: true, deletedAt: null, OR: [{ id: anchor }, { supervisorId: anchor }] },
    select: { id: true, name: true, supervisorId: true }, orderBy: { name: "asc" } });
  return { current, periodKey, users: executorCandidates(anchor, users).map(({ id, name }) => ({ id, name })) };
}
export async function GET(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "assign", async (actor, id) => {
    const { current, users } = await choices(actor, id);
    return mobileSuccess({ executorId: current.executorId, users });
  });
}
export async function POST(request: Request, { params }: Context) {
  return withTask(request, (await params).id, "assign", async (actor, id) => {
    const input = z.object({ executorId: taskId, expectedExecutorId: taskId.nullable() }).parse(await request.json());
    const { current, users, periodKey } = await choices(actor, id);
    if (input.expectedExecutorId !== current.executorId) throw new ConflictError("Phân công đã thay đổi. Vui lòng tải lại.");
    if (!users.some(user => user.id === input.executorId)) throw new ForbiddenError("Người thực hiện nằm ngoài phạm vi phân công.");
    await writeExecutorAssignment(actor.userId, current, input.executorId, periodKey);
    return mobileSuccess({ id }, "Đã cập nhật người thực hiện.");
  });
}
