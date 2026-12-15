import { Role } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";

const mocks = vi.hoisted(() => ({
  requireActor: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/actor", () => ({ requireActor: mocks.requireActor }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

import { checkOutAction, getVietnamCurrentDateStr } from "../actions";

const userId = "attendance-action-test-user";
const settingId = "attendance-action-test-setting";
const validSelfie = "data:image/jpeg;base64,/9j/2Q==";

describe("timekeeping check-out action", () => {
  beforeAll(async () => {
    await prisma.timekeepingLog.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.timekeepingSetting.deleteMany({ where: { id: settingId } });

    await prisma.user.create({
      data: {
        id: userId,
        email: "attendance.action@test.local",
        name: "Attendance Action Test",
        passwordHash: "test",
        role: Role.ACCOUNTANT,
      },
    });
    await prisma.timekeepingSetting.create({
      data: {
        id: settingId,
        effectiveDate: new Date(),
        versionNote: "attendance-action-test",
        workingDays: ["CN", "T2", "T3", "T4", "T5", "T6", "T7"],
        rolesRequireSelfie: [Role.ACCOUNTANT],
        isActive: true,
      },
    });
  });

  beforeEach(async () => {
    mocks.requireActor.mockReset();
    mocks.revalidatePath.mockReset();
    mocks.requireActor.mockResolvedValue({
      userId,
      role: Role.ACCOUNTANT,
      roles: [Role.ACCOUNTANT],
    });

    await prisma.timekeepingLog.deleteMany({ where: { userId } });
    await prisma.timekeepingLog.create({
      data: {
        userId,
        date: await getVietnamCurrentDateStr(),
        checkInTime: new Date(Date.now() - 60 * 60 * 1000),
        checkInPhoto: "data:image/jpeg;base64,Y2hlY2staW4=",
      },
    });
  });

  afterAll(async () => {
    await prisma.timekeepingLog.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.timekeepingSetting.deleteMany({ where: { id: settingId } });
  });

  it("rejects check-out without a new selfie when the role requires one", async () => {
    const result = await checkOutAction({ locationName: "Test office" });

    expect(result.success).toBe(false);
    expect(result.error).toContain("selfie mới");
    const log = await prisma.timekeepingLog.findFirstOrThrow({ where: { userId } });
    expect(log.checkOutTime).toBeNull();
    expect(log.checkOutPhoto).toBeNull();
  });

  it("stores the check-out selfie separately from the check-in selfie", async () => {
    const result = await checkOutAction({
      photoUrl: validSelfie,
      lat: 10.779099,
      lng: 106.695947,
      locationName: "Test office",
    });

    expect(result.success).toBe(true);
    const log = await prisma.timekeepingLog.findFirstOrThrow({ where: { userId } });
    expect(log.checkInPhoto).toBe("data:image/jpeg;base64,Y2hlY2staW4=");
    expect(log.checkOutPhoto).toBe(validSelfie);
  });

  it("rejects non-image content before updating attendance", async () => {
    const result = await checkOutAction({ photoUrl: "not-an-image" });

    expect(result.success).toBe(false);
    expect(result.error).toContain("không hợp lệ");
    const log = await prisma.timekeepingLog.findFirstOrThrow({ where: { userId } });
    expect(log.checkOutTime).toBeNull();
  });
});
