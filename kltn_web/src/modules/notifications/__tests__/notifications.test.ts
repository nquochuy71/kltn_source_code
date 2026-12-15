import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { NotificationService } from "../service";
import { subscribeNotification, type NotificationEvent } from "@/lib/notification-realtime";

describe("In-App Notification & Realtime Service (KLTN-NOTI-001)", () => {
  const userAId = "test-notif-user-a";
  const userBId = "test-notif-user-b";
  const userCId = "test-notif-user-c";

  beforeAll(async () => {
    // Dọn dẹp bản ghi cũ nếu có
    await prisma.notification.deleteMany({
      where: { userId: { in: [userAId, userBId, userCId] } },
    });
    await prisma.leaveRequest.deleteMany({
      where: { userId: { in: [userAId, userBId, userCId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [userAId, userBId, userCId] } },
    });

    // Tạo test users
    await prisma.user.createMany({
      data: [
        {
          id: userAId,
          email: "user-a-notif@test.com",
          name: "User A Manager",
          passwordHash: "dummy-hash",
          role: "MANAGER",
        },
        {
          id: userBId,
          email: "user-b-notif@test.com",
          name: "User B Accountant",
          passwordHash: "dummy-hash",
          role: "ACCOUNTANT",
          supervisorId: userAId,
        },
        {
          id: userCId,
          email: "user-c-notif@test.com",
          name: "User C Reviewer",
          passwordHash: "dummy-hash",
          role: "ACCOUNTANT",
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({
      where: { userId: { in: [userAId, userBId, userCId] } },
    });
    await prisma.leaveRequest.deleteMany({
      where: { userId: { in: [userAId, userBId, userCId] } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: [userAId, userBId, userCId] } },
    });
  });

  it("1. Phát thông báo tới người nhận và kích hoạt SSE realtime event", async () => {
    const receivedEvents: NotificationEvent[] = [];
    const unsubscribe = subscribeNotification(userBId, (e) => {
      receivedEvents.push(e);
    });

    await NotificationService.emit({
      type: "TASK_ASSIGNED",
      recipientIds: [userBId],
      title: "Bạn được giao công việc mới",
      body: "Kê khai thuế quý 1/2026",
      link: "/work?taskId=task-test-1",
      excludeActorId: userAId,
      skipAggregation: true,
    });

    unsubscribe();

    // Verify DB
    const { notifications, unreadCount } = await NotificationService.getUserNotifications(userBId);
    expect(notifications.length).toBeGreaterThanOrEqual(1);
    expect(unreadCount).toBeGreaterThanOrEqual(1);

    const created = notifications.find((n) => n.title === "Bạn được giao công việc mới");
    expect(created).toBeDefined();
    expect(created?.body).toBe("Kê khai thuế quý 1/2026");
    expect(created?.type).toBe("TASK_ASSIGNED");
    expect(created?.read).toBe(false);

    // Verify SSE event captured
    expect(receivedEvents.length).toBe(1);
    expect(receivedEvents[0].notification.title).toBe("Bạn được giao công việc mới");
  });

  it("2. Tự động loại trừ người phát sinh sự kiện (excludeActorId)", async () => {
    await NotificationService.emit({
      type: "TASK_COMMENTED",
      recipientIds: [userAId, userBId],
      title: "Bình luận mới",
      body: "User A đã thêm bình luận",
      excludeActorId: userAId, // User A là người bình luận
    });

    const notifsUserA = await NotificationService.getUserNotifications(userAId);
    const notifUserAFound = notifsUserA.notifications.find((n) => n.title === "Bình luận mới");
    expect(notifUserAFound).toBeUndefined();

    const notifsUserB = await NotificationService.getUserNotifications(userBId);
    const notifUserBFound = notifsUserB.notifications.find((n) => n.title === "Bình luận mới");
    expect(notifUserBFound).toBeDefined();
  });

  it("3. Chống tạo trùng lặp với dedupeKey (Idempotency)", async () => {
    const dedupeKey = "task:test-dedupe-task:assigned:user-c";

    // Lần 1
    await NotificationService.emit({
      type: "TASK_ASSIGNED",
      recipientIds: [userCId],
      title: "Thông báo duy nhất",
      body: "Chỉ nhận 1 lần duy nhất",
      dedupeKey,
    });

    // Lần 2 (Retry cùng dedupeKey)
    await NotificationService.emit({
      type: "TASK_ASSIGNED",
      recipientIds: [userCId],
      title: "Thông báo duy nhất",
      body: "Chỉ nhận 1 lần duy nhất",
      dedupeKey,
    });

    const count = await prisma.notification.count({
      where: { userId: userCId, dedupeKey: `${dedupeKey}:${userCId}` },
    });
    expect(count).toBe(1);
  });

  it("4. Đánh dấu đã đọc cho 1 thông báo cụ thể (kèm bảo vệ userId)", async () => {
    const { notifications } = await NotificationService.getUserNotifications(userBId);
    const unreadNotif = notifications.find((n) => !n.read);
    expect(unreadNotif).toBeDefined();

    // Thử dùng user khác (User A) để đánh dấu thông báo của User B -> Không được phép
    const fakeUpdate = await NotificationService.markNotificationAsRead(userAId, unreadNotif!.id);
    expect(fakeUpdate).toBeNull();

    // Đúng chủ sở hữu User B
    const updated = await NotificationService.markNotificationAsRead(userBId, unreadNotif!.id);
    expect(updated).toBeDefined();
    expect(updated?.read).toBe(true);
    expect(updated?.readAt).toBeInstanceOf(Date);
  });

  it("5. Đánh dấu tất cả thông báo là đã đọc (Mark all as read)", async () => {
    // Tạo thêm 2 thông báo chưa đọc cho User B
    await NotificationService.emit({
      type: "TASK_STUCK",
      recipientIds: [userBId],
      title: "Thông báo 1",
      body: "Test body 1",
    });
    await NotificationService.emit({
      type: "TASK_RESOLVED",
      recipientIds: [userBId],
      title: "Thông báo 2",
      body: "Test body 2",
    });

    const before = await NotificationService.getUserNotifications(userBId);
    expect(before.unreadCount).toBeGreaterThan(0);

    await NotificationService.markAllNotificationsAsRead(userBId);

    const after = await NotificationService.getUserNotifications(userBId);
    expect(after.unreadCount).toBe(0);
    expect(after.notifications.every((n) => n.read === true)).toBe(true);
  });

  it("6. Cô lập lỗi (Fault Isolation): Lỗi gửi thông báo không làm ném lỗi ra caller", async () => {
    // Gửi recipient rỗng hoặc không tồn tại / input rỗng không ném ngoại lệ
    await expect(
      NotificationService.emit({
        recipientIds: [null, undefined, ""],
        title: "Test safe",
      })
    ).resolves.not.toThrow();
  });

  it("7. Hiển thị cảnh báo đơn nghỉ phép đang chờ cho quản lý của nhân viên", async () => {
    const leaveRequest = await prisma.leaveRequest.create({
      data: {
        userId: userBId,
        leaveType: "ANNUAL",
        startDate: new Date("2030-05-06T00:00:00.000Z"),
        endDate: new Date("2030-05-06T00:00:00.000Z"),
        daysCount: 1,
        reason: "Test cảnh báo cho quản lý trực tiếp",
        status: "PENDING",
      },
    });

    try {
      const alerts = await NotificationService.getUserAlerts(userAId, "MANAGER", ["MANAGER"]);
      expect(alerts).toContainEqual({
        title: "1 đơn nghỉ phép chờ bạn phê duyệt",
        link: "/hr/nghi-phep/phe-duyet?status=PENDING",
      });
    } finally {
      await prisma.leaveRequest.delete({ where: { id: leaveRequest.id } });
    }
  });
});
