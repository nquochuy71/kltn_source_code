import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getMobileAuthUser, mobileError, mobileOptions, mobileSuccess } from "@/lib/mobile-auth";
import { getUserRoles } from "@/lib/rbac";
import { AppError } from "@/lib/errors";
import { toggleChecklistItem } from "@/modules/ops/service";
import { assertMobileTaskPermission } from "@/modules/ops/mobile-task-access";

const ChecklistSchema = z.object({ checklistItemId: z.string().min(1), done: z.boolean() }).strict();
export async function OPTIONS() { return mobileOptions(); }

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getMobileAuthUser(req);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    await assertMobileTaskPermission(user);
    const { id } = await params;
    if (!id) return mobileError("INVALID_INPUT", "Mã công việc không hợp lệ", 400);
    const parsed = ChecklistSchema.safeParse(await req.json());
    if (!parsed.success) return mobileError("INVALID_INPUT", "Dữ liệu checklist không hợp lệ", 400);
    const item = await prisma.taskChecklistItem.findFirst({ where: { id: parsed.data.checklistItemId, taskId: id }, select: { id: true } });
    if (!item) return mobileError("NOT_FOUND", "Không tìm thấy mục checklist", 404);
    await toggleChecklistItem({ userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) }, item.id, parsed.data.done);
    return mobileSuccess({ id: item.id, done: parsed.data.done }, "Đã cập nhật checklist");
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    if (error instanceof SyntaxError) return mobileError("INVALID_INPUT", "Dữ liệu không hợp lệ", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể cập nhật checklist. Vui lòng thử lại.", 500);
  }
}
