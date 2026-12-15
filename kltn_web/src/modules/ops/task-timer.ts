import "server-only";
import { prisma } from "@/lib/db";

/**
 * Điều kiện "người đang làm việc này" = executor (nếu có) hoặc assignee.
 */
const doerOf = (userId: string) => ({
  OR: [
    { executorId: userId },
    { AND: [{ executorId: null }, { assigneeId: userId }] },
  ],
});

/**
 * Tạm dừng MỌI task đang chạy của 1 người (trừ `exceptId`). Đồng hồ đóng băng ngay.
 * `byCheckout=true` → đánh dấu `autoPaused` để TỰ tiếp tục khi người đó check-in lại.
 * Chỉ đụng task ĐANG CHẠY (IN_PROGRESS, đã bắt đầu, chưa tạm dừng, không chờ tài liệu).
 */
export async function pauseUserRunningTasks(
  userId: string,
  opts: { exceptId?: string; byCheckout?: boolean } = {}
): Promise<number> {
  const r = await prisma.task.updateMany({
    where: {
      deletedAt: null,
      status: "IN_PROGRESS",
      startedAt: { not: null },
      pausedAt: null,
      waitStartedAt: null,
      ...doerOf(userId),
      ...(opts.exceptId ? { NOT: { id: opts.exceptId } } : {}),
    },
    data: { pausedAt: new Date(), autoPaused: !!opts.byCheckout },
  });
  return r.count;
}

/**
 * TỰ tiếp tục các task bị auto-dừng (autoPaused) khi người đó quay lại.
 * Cộng dồn quãng nghỉ vào pausedSeconds → đồng hồ chạy tiếp đúng, không đếm phần qua đêm.
 */
export async function resumeAutoPausedTasks(userId: string): Promise<number> {
  const rows = await prisma.task.findMany({
    where: {
      deletedAt: null,
      status: "IN_PROGRESS",
      autoPaused: true,
      pausedAt: { not: null },
      ...doerOf(userId),
    },
    select: { id: true, pausedAt: true, pausedSeconds: true },
  });
  const now = Date.now();
  for (const t of rows) {
    const add = Math.max(
      0,
      Math.floor((now - t.pausedAt!.getTime()) / 1000)
    );
    await prisma.task.update({
      where: { id: t.id },
      data: {
        pausedAt: null,
        autoPaused: false,
        pausedSeconds: t.pausedSeconds + add,
      },
    });
  }
  return rows.length;
}
