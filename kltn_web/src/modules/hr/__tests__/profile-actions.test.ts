import bcrypt from "bcryptjs";
import { Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const mocks = vi.hoisted(() => ({
  getActor: vi.fn(),
  revalidatePath: vi.fn(),
  saveFile: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock("@/lib/actor", () => ({ getActor: mocks.getActor }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/storage", () => ({
  saveFile: mocks.saveFile,
  deleteFile: mocks.deleteFile,
}));

import {
  changeMyPasswordAction,
  getMyProfileAction,
  updateMyAvatarAction,
  updateMyProfileAction,
} from "../profile-actions";

const userAId = "profile-test-user-a";
const userBId = "profile-test-user-b";
const userIds = [userAId, userBId];
const oldPassword = "OldPassword123";

async function clearProfileAuditLogs() {
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { userId: { in: userIds } },
        { action: { in: ["employee.profile.self_update", "user.password.self_change"] }, entityId: { in: userIds } },
      ],
    },
  });
}

describe("employee self-service profile actions", () => {
  beforeAll(async () => {
    await clearProfileAuditLogs();
    await prisma.employeeProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });

    const passwordHash = await bcrypt.hash(oldPassword, 10);
    await prisma.user.createMany({
      data: [
        {
          id: userAId,
          email: "profile.a@test.local",
          name: "Profile User A",
          passwordHash,
          role: Role.ACCOUNTANT,
        },
        {
          id: userBId,
          email: "profile.b@test.local",
          name: "Profile User B",
          passwordHash,
          role: Role.SALES,
        },
      ],
    });
    await prisma.employeeProfile.createMany({
      data: [
        { userId: userAId, code: "PROFILE-A", phone: "0901000001", annualLeave: 12, leaveUsed: 2 },
        { userId: userBId, code: "PROFILE-B", phone: "0901000002", annualLeave: 12, leaveUsed: 0 },
      ],
    });
  });

  beforeEach(async () => {
    mocks.getActor.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.saveFile.mockReset();
    mocks.deleteFile.mockReset();
    mocks.getActor.mockResolvedValue({ userId: userAId, role: Role.ACCOUNTANT, roles: ["ACCOUNTANT"] });
    mocks.saveFile.mockResolvedValue({
      storageKey: `avatars/${userAId}/avatar-test.png`,
      driver: "s3",
      size: 12,
      contentType: "image/png",
    });
    mocks.deleteFile.mockResolvedValue(undefined);
    await clearProfileAuditLogs();
    await prisma.employeeProfile.update({
      where: { userId: userAId },
      data: { phone: "0901000001", address: null, birthday: null, avatarKey: null },
    });
  });

  afterAll(async () => {
    await clearProfileAuditLogs();
    await prisma.employeeProfile.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  });

  it("returns only the signed-in user's profile", async () => {
    const result = await getMyProfileAction();

    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.id).toBe(userAId);
    expect(result.data.phone).toBe("0901000001");
    expect(result.data.code).toBe("PROFILE-A");
  });

  it("updates only the signed-in user's editable fields", async () => {
    const result = await updateMyProfileAction({
      userId: userBId,
      phone: "0909999999",
      birthday: "2000-05-10",
      address: "Địa chỉ tự cập nhật",
    } as never);

    expect(result.success).toBe(true);
    const [profileA, profileB, auditLog] = await Promise.all([
      prisma.employeeProfile.findUnique({ where: { userId: userAId } }),
      prisma.employeeProfile.findUnique({ where: { userId: userBId } }),
      prisma.auditLog.findFirst({ where: { userId: userAId, action: "employee.profile.self_update" } }),
    ]);
    expect(profileA?.phone).toBe("0909999999");
    expect(profileA?.address).toBe("Địa chỉ tự cập nhật");
    expect(profileB?.phone).toBe("0901000002");
    expect(auditLog?.entityType).toBe("EmployeeProfile");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/profile");
  });

  it("uploads a verified image and stores it only on the signed-in user's profile", async () => {
    const pngBytes = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00,
    ]);
    const formData = new FormData();
    formData.set("avatar", new File([pngBytes], "portrait.png", { type: "image/png" }));

    const result = await updateMyAvatarAction(formData);

    expect(result.success).toBe(true);
    const [profileA, profileB, auditLog] = await Promise.all([
      prisma.employeeProfile.findUnique({ where: { userId: userAId } }),
      prisma.employeeProfile.findUnique({ where: { userId: userBId } }),
      prisma.auditLog.findFirst({ where: { userId: userAId, action: "employee.avatar.self_update" } }),
    ]);
    expect(profileA?.avatarKey).toBe(`avatars/${userAId}/avatar-test.png`);
    expect(profileB?.avatarKey).toBeNull();
    expect(auditLog?.entityType).toBe("EmployeeProfile");
    expect(mocks.saveFile).toHaveBeenCalledWith(
      expect.any(Buffer),
      "avatar.png",
      expect.objectContaining({
        folder: `avatars/${userAId}`,
        contentType: "image/png",
      }),
    );
  });

  it("rejects a file whose declared image type does not match its content", async () => {
    const formData = new FormData();
    formData.set("avatar", new File(["not-an-image"], "portrait.png", { type: "image/png" }));

    const result = await updateMyAvatarAction(formData);

    expect(result.success).toBe(false);
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });

  it("rejects an incorrect current password", async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userAId }, select: { passwordHash: true } });

    const result = await changeMyPasswordAction({
      currentPassword: "WrongPassword123",
      newPassword: "NewPassword123",
      confirmPassword: "NewPassword123",
    });

    const after = await prisma.user.findUniqueOrThrow({ where: { id: userAId }, select: { passwordHash: true } });
    expect(result.success).toBe(false);
    expect(after.passwordHash).toBe(before.passwordHash);
  });

  it("changes the signed-in user's password and records an audit log", async () => {
    const result = await changeMyPasswordAction({
      currentPassword: oldPassword,
      newPassword: "NewPassword123",
      confirmPassword: "NewPassword123",
    });

    expect(result.success).toBe(true);
    const [userA, userB, auditLog] = await Promise.all([
      prisma.user.findUniqueOrThrow({ where: { id: userAId }, select: { passwordHash: true } }),
      prisma.user.findUniqueOrThrow({ where: { id: userBId }, select: { passwordHash: true } }),
      prisma.auditLog.findFirst({ where: { userId: userAId, action: "user.password.self_change" } }),
    ]);
    expect(await bcrypt.compare("NewPassword123", userA.passwordHash)).toBe(true);
    expect(await bcrypt.compare(oldPassword, userB.passwordHash)).toBe(true);
    expect(auditLog?.entityId).toBe(userAId);

    const restoredPasswordHash = await bcrypt.hash(oldPassword, 10);
    await prisma.user.update({ where: { id: userAId }, data: { passwordHash: restoredPasswordHash } });
  });
});
