import type { Prisma } from "@prisma/client";
import type { SeedEmployees } from "./seed-employees";

export async function seedLeaveAllocations(tx: Prisma.TransactionClient, employees: SeedEmployees, year: number) {
  const reviewedAt = new Date(`${year}-01-01`);
  for (const userId of Object.values(employees)) {
    const approverId = userId === employees.ceo ? employees.hr : employees.ceo;
    const id = `demo-allocation-${userId}-${year}`;
    const startDate = `${year}-01-01`;
    const endDate = `${year}-12-31`;
    await tx.leaveAllocation.upsert({
      where: { id }, update: {},
      create: {
        id, userId, name: `Phép năm ${year}`, leaveTypeCode: "ANNUAL", type: "REGULAR",
        status: "APPROVED", days: 12, startDate, endDate,
        createdById: employees.hr, reviewedById: approverId, reviewedAt, createdAt: reviewedAt,
        credits: { create: { key: "regular", days: 12, effectiveDate: startDate, expiresAt: endDate } },
      },
    });
  }
}
