import { prisma } from "@/lib/db";
import { publishNotification } from "@/lib/notification-realtime";
import { getSubordinateUserIds, hasEffectivePermission } from "@/lib/rbac";
import { calendarEventPath } from "@/modules/calendar/event-path";
import { hasOrganizationWideLeaveScope } from "@/modules/hr/leave-policy";
import type { Prisma, Role } from "@prisma/client";
import { z } from "zod";
import { NotFoundError } from "@/lib/errors";
import { pushConfiguration } from "./push-devices";
import { webPushConfig } from "./web-push-service";
import { notificationPriority } from "./policy";

const NotificationPageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  filter: z.enum(["all", "unread"]).default("all"),
  category: z.enum(["all", "attendance", "leave", "tasks", "finance", "crm"]).default("all"),
  search: z.string().trim().max(200).default(""),
  since: z.coerce.date().optional(),
  cursor: z.string().trim().min(1).max(128).optional(),
});

function withCalendarEventLink<T extends { link: string | null; entityType: string | null; entityId: string | null }>(item: T): T {
  return item.link === "/calendar" && item.entityType === "CalendarEvent" && item.entityId
    ? { ...item, link: calendarEventPath(item.entityId) }
    : item;
}

export type EmitNotificationInput = {
  type?: string;
  recipientIds: (string | null | undefined)[];
  title: string;
  body?: string | null;
  link?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  dedupeKey?: string | null;
  excludeActorId?: string | null;
  skipAggregation?: boolean;
};

export type Alert = {
  title: string;
  link: string;
};

export class NotificationService {
  /**
   * Phát thông báo in-app an toàn tới danh sách người nhận.
   * Tự động lọc trùng, lọc người gửi (nếu có excludeActorId), chống trùng bằng dedupeKey,
   * lưu DB và bắn realtime qua SSE.
   * Lỗi khi phát thông báo được cô lập để không làm hỏng giao dịch nghiệp vụ chính.
   */
  static async emit(input: EmitNotificationInput): Promise<void> {
    try {
      const type = input.type || "OTHER";
      const validRecipientIds = Array.from(
        new Set(
          input.recipientIds
            .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
            .filter((id) => (input.excludeActorId ? id !== input.excludeActorId : true))
        )
      );

      if (validRecipientIds.length === 0) {
        return;
      }

      for (const recipientId of validRecipientIds) {
        try {
          const userDedupeKey = input.dedupeKey
            ? `${input.dedupeKey}:${recipientId}`
            : undefined;

          // Nếu có dedupeKey, kiểm tra xem đã tồn tại chưa
          if (userDedupeKey) {
            const existing = await prisma.notification.findUnique({
              where: { dedupeKey: userDedupeKey },
              select: { id: true },
            });
            if (existing) {
              continue;
            }
          }

          const created = await prisma.notification.create({
            data: {
              userId: recipientId,
              title: input.title,
              body: input.body ?? null,
              link: input.link ?? null,
              type,
              entityType: input.entityType ?? null,
              entityId: input.entityId ?? null,
              dedupeKey: userDedupeKey,
              pushPending: pushConfiguration().enabled || webPushConfig().enabled,
              priority: notificationPriority(type),
            },
          });

          // Bắn realtime SSE tới client
          publishNotification(recipientId, {
            id: created.id,
            title: created.title,
            body: created.body,
            link: created.link,
            type: created.type,
            createdAt: created.createdAt,
          });
        } catch (itemErr: unknown) {
          // Bỏ qua lỗi unique constraint nếu race condition dedupeKey
          const isUniqueViolation =
            typeof itemErr === "object" &&
            itemErr !== null &&
            "code" in itemErr &&
            (itemErr as { code?: string }).code === "P2002";

          if (!isUniqueViolation) {
            console.error(`[NotificationService] Lỗi tạo thông báo cho user ${recipientId}:`, itemErr);
          }
        }
      }
    } catch (err) {
      console.error("[NotificationService.emit] Lỗi không xác định khi phát thông báo:", err);
    }
  }

  /**
   * Lấy danh sách thông báo và số lượng chưa đọc của user
   */
  static async getUserNotifications(userId: string, limit = 20, db: Prisma.TransactionClient = prisma) {
    const [notifications, unreadCount] = await Promise.all([
      db.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      db.notification.count({
        where: { userId, read: false },
      }),
    ]);

    return {
      notifications: notifications.map(withCalendarEventLink),
      unreadCount,
    };
  }

  static async getUserNotificationPage(userId: string, rawQuery: unknown, db: Prisma.TransactionClient = prisma) {
    const { page, limit, filter, category, cursor, search, since } = NotificationPageSchema.parse(rawQuery);
    const prefixes = { all: [], attendance: ["ATTENDANCE", "TIMEKEEPING", "SHIFT"], leave: ["LEAVE", "ATTENDANCE", "TIMEKEEPING", "SHIFT"], tasks: ["TASK"], finance: ["INVOICE", "PAYMENT", "VAT", "FINANCE"], crm: ["CRM", "LEAD", "CONTRACT"] }[category];
    const where: Prisma.NotificationWhereInput = {
      userId, ...(filter === "unread" ? { read: false } : {}),
      ...(prefixes.length ? { OR: prefixes.map(prefix => ({ type: { startsWith: prefix } })) } : {}),
      ...(since ? { createdAt: { gte: since } } : {}),
      ...(search ? { AND: [{ OR: [{ title: { contains: search, mode: "insensitive" } }, { body: { contains: search, mode: "insensitive" } }] }] } : {}),
    };
    // The cursor must belong to this recipient. A read anchor is still valid
    // for the unread filter, so marking an item read does not skip older items.
    const anchor = cursor ? await db.notification.findFirst({ where: { id: cursor, userId }, select: { id: true, createdAt: true } }) : null;
    if (cursor && !anchor) throw new NotFoundError("Vị trí tải tiếp không còn hợp lệ. Vui lòng làm mới danh sách.");
    const [totalItems, unreadCount, records] = await Promise.all([
      db.notification.count({ where }),
      db.notification.count({ where: { userId, read: false } }),
      db.notification.findMany({
        where: { ...where, ...(anchor ? { AND: [...(Array.isArray(where.AND) ? where.AND : []), { OR: [
          { createdAt: { lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, id: { lt: anchor.id } },
        ] }] } : {}) },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: cursor ? 0 : (page - 1) * limit,
        take: limit + 1,
      }),
    ]);
    const notifications = records.slice(0, limit);
    const hasMore = records.length > limit;
    return {
      notifications: notifications.map(withCalendarEventLink), unreadCount,
      pagination: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit), hasMore,
        nextCursor: hasMore ? notifications.at(-1)?.id ?? null : null },
    };
  }

  static async getUnreadCount(userId: string) {
    return prisma.notification.count({ where: { userId, read: false } });
  }

  /**
   * Đánh dấu 1 thông báo cụ thể là đã đọc (đảm bảo đúng userId)
   */
  static async markNotificationAsRead(userId: string, notificationId: string) {
    await prisma.notification.updateMany({
      where: { id: notificationId, userId, read: false },
      data: { read: true, readAt: new Date() },
    });
    return prisma.notification.findFirst({ where: { id: notificationId, userId } });
  }

  /**
   * Đánh dấu tất cả thông báo chưa đọc của user là đã đọc
   */
  static async markAllNotificationsAsRead(userId: string) {
    return prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true, readAt: new Date() },
    });
  }

  /**
   * Tính các cảnh báo động (Alerts) trong hệ thống
   */
  static async getUserAlerts(userId: string, role: Role, roles: string[] = [role]): Promise<Alert[]> {
    const now = new Date();
    const alerts: Alert[] = [];

    try {
      // 1. Task quá hạn của chính mình
      const overdueTasksCount = await prisma.task.count({
        where: {
          deletedAt: null,
          parentTaskId: null,
          assigneeId: userId,
          status: { notIn: ["DONE", "SUBMITTED", "DELIVERED"] },
          dueAt: { lt: now },
        },
      });

      if (overdueTasksCount > 0) {
        alerts.push({
          title: `${overdueTasksCount} công việc của bạn đã quá hạn`,
          link: "/tasks?mine=1",
        });
      }

      const stuckTasks = await prisma.task.findMany({
        where: { deletedAt: null, status: "STUCK", OR: [{ managerId: userId }, { assigneeId: userId }] },
        select: { id: true, parentTaskId: true },
      });
      const stuckCount = new Set(stuckTasks.map(task => task.parentTaskId ?? task.id)).size;
      if (stuckCount) alerts.push({ title: `${stuckCount} công việc vướng mắc cần bạn xử lý`, link: "/work/stuck" });

      // 2. Đơn nghỉ phép chờ duyệt trong đúng phạm vi tổ chức của người dùng.
      // approverId chỉ có giá trị sau khi đơn đã được xử lý nên không thể dùng
      // trường này để xác định hàng chờ của quản lý.
      const canApproveLeave =
        roles.includes("CEO") ||
        (await hasEffectivePermission(userId, "hr.leave.approve", role));
      let pendingLeavesCount = 0;

      if (canApproveLeave) {
        if (hasOrganizationWideLeaveScope(roles)) {
          pendingLeavesCount = await prisma.leaveRequest.count({
            where: { status: { in: ["PENDING", "CANCEL_REQUESTED"] }, userId: { not: userId },
              OR: [{ assignedApproverId: userId }, { escalatedApproverId: userId }, { approvalMode: null }],
            },
          });
        } else {
          const subordinateUserIds = await getSubordinateUserIds(userId);
          pendingLeavesCount = await prisma.leaveRequest.count({ where: {
            status: { in: ["PENDING", "CANCEL_REQUESTED"] }, userId: { not: userId },
            OR: [{ assignedApproverId: userId }, { escalatedApproverId: userId }, ...(subordinateUserIds.length ? [{ approvalMode: null, userId: { in: subordinateUserIds } }] : [])],
          } });
        }
      }

      if (pendingLeavesCount > 0) {
        alerts.push({
          title: `${pendingLeavesCount} đơn nghỉ phép chờ bạn phê duyệt`,
          link: "/hr/nghi-phep/phe-duyet?status=PENDING",
        });
      }
    } catch (err) {
      console.error("[NotificationService.getUserAlerts] Lỗi tính cảnh báo động:", err);
    }

    return alerts;
  }
}

export async function withNotificationTransaction<T>(
  work: (tx: Prisma.TransactionClient, enqueue: (input: Prisma.NotificationCreateArgs) => Promise<void>) => Promise<T>,
  options?: { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
): Promise<T> {
  const rows: Array<Awaited<ReturnType<typeof prisma.notification.create>>> = [];
  const result = await prisma.$transaction((tx) => work(tx, async ({ data }) => {
    rows.push(await tx.notification.create({
      data: { ...data, priority: notificationPriority(data.type ?? "SYSTEM"), pushPending: pushConfiguration().enabled || webPushConfig().enabled },
    }));
  }), options);
  for (const row of rows) publishNotification(row.userId, row);
  return result;
}
