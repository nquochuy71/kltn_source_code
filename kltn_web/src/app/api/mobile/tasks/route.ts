import { getUserRoles } from "@/lib/rbac";
import { createAdHocTask, getAdHocCreateOptions } from "@/modules/tasks/adhoc-service";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  getMobileAuthUser,
  mobileSuccess,
  mobileError,
  mobileOptions,
} from "@/lib/mobile-auth";
import type { TaskStatus, Prisma } from "@prisma/client";
import { AppError } from "@/lib/errors";
import { assertMobileTaskPermission } from "@/modules/ops/mobile-task-access";

export async function OPTIONS() {
  return mobileOptions();
}

export async function GET(req: NextRequest) {
  try {
    const user = await getMobileAuthUser(req);
    if (!user) {
      return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    }

    const { searchParams } = new URL(req.url);
    if (searchParams.get("view") === "create-options") {
      return mobileSuccess(await getAdHocCreateOptions({ userId: user.id, role: user.role }));
    }
    await assertMobileTaskPermission(user);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
    const status = searchParams.get("status") as TaskStatus | null;
    const period = searchParams.get("period");

    const isPrivileged =
      user.role === "CEO" || user.role === "MANAGER" || user.role === "HR";

    // Phân tầng điều phối & Chống rác màn hình theo chuẩn ERP KLTN-TASK-004
    const personalConditions: Prisma.TaskWhereInput[] = [
      { executorId: user.id },
      { assigneeId: user.id, executorId: null },
      { assigneeId: user.id, status: "REVIEW" as TaskStatus },
    ];

    if (isPrivileged) {
      personalConditions.push({ managerId: user.id, status: "REVIEW" as TaskStatus });
    }

    const where: Prisma.TaskWhereInput = {
      deletedAt: null,
      AND: [
        {
          OR: [
            { parentTaskId: { not: null } },
            { children: { none: {} } },
          ],
        },
        {
          OR: personalConditions,
        },
      ],
    };

    if (status) {
      where.status = status;
    }
    if (period) {
      where.period = period;
    }

    const [totalItems, tasks] = await Promise.all([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        include: {
          customer: {
            select: { id: true, name: true, taxCode: true },
          },
          checklist: {
            select: { id: true, done: true },
          },
        },
      }),
    ]);

    const items = tasks.map((t) => {
      const totalChecklist = t.checklist.length;
      const doneChecklist = t.checklist.filter((c) => c.done).length;

      return {
        id: t.id,
        title: t.title,
        type: t.type,
        period: t.period,
        status: t.status,
        customer: t.customer
          ? {
              id: t.customer.id,
              name: t.customer.name,
              taxCode: t.customer.taxCode,
            }
          : null,
        dueAt: t.dueAt ? t.dueAt.toISOString() : null,
        checklistCount: {
          total: totalChecklist,
          done: doneChecklist,
        },
      };
    });

    return mobileSuccess(
      {
        items,
        pagination: {
          page,
          limit,
          totalItems,
          totalPages: Math.ceil(totalItems / limit),
        },
      },
      "Lấy danh sách công việc thành công"
    );
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    const message = error instanceof Error ? error.message : "Lỗi máy chủ";
    return mobileError("INTERNAL_SERVER_ERROR", message, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getMobileAuthUser(req);
    if (!user) return mobileError("UNAUTHORIZED", "Vui lòng đăng nhập để tiếp tục", 401);
    const { createdCount, ids } = await createAdHocTask({ userId: user.id, role: user.role, roles: await getUserRoles(user.id, user.role) }, await req.json());
    return mobileSuccess({ createdCount, ids }, "Đã tạo công việc", 201);
  } catch (error) {
    if (error instanceof AppError) return mobileError(error.code, error.userMessage, error.httpStatus);
    if (error instanceof SyntaxError) return mobileError("INVALID_INPUT", "Dữ liệu không hợp lệ", 400);
    return mobileError("INTERNAL_SERVER_ERROR", "Không thể tạo công việc.", 500);
  }
}
