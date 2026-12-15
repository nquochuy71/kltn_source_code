import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { ensureLeaveHistory, lockLeaveOwner } = await import("../src/modules/hr/leave-balances");
  const { reserveAllocatedLeave } = await import("../src/modules/hr/leave-allocation-ledger");
  const marker = "leave.allocations.legacy_migrated";
  try {
    const permissionMarker = "leave.allocations.permissions_v1";
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${permissionMarker}))`;
      if (await tx.systemSetting.findUnique({ where: { key: permissionMarker } })) return;
      const roles = await tx.customRole.findMany({ where: { code: { in: ["HR", "CEO"] }, isSystem: true }, select: { code: true } });
      for (const role of roles) await tx.rolePermission.upsert({ where: { roleCode_permission: { roleCode: role.code, permission: "hr.leave.allocate" } }, update: {}, create: { roleCode: role.code, permission: "hr.leave.allocate" } });
      await tx.systemSetting.create({ data: { key: permissionMarker, value: "true" } });
    });
    if (await prisma.systemSetting.findUnique({ where: { key: marker } })) {
      process.stdout.write("Legacy allocations already migrated. No changes.\n"); return;
    }
    const currentYear = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric" }).format(new Date()));
    const users = await prisma.user.findMany({ where: { OR: [{ employeeProfile: { isNot: null } }, { leaveBalances: { some: {} } }, { leaveRequests: { some: {} } }] }, select: { id: true } });
    let converted = 0;
    for (const user of users) await prisma.$transaction(async tx => {
      await lockLeaveOwner(tx, user.id);
      if (await tx.systemSetting.findUnique({ where: { key: `${marker}:${user.id}` } })) return;
      await ensureLeaveHistory(tx, user.id);
      const profile = await tx.employeeProfile.findUnique({ where: { userId: user.id } });
      // One-time conversion of EXISTING entitlements, never a new recurring grant.
      if (profile) {
        const charged = await tx.leaveYearCharge.aggregate({ where: { year: currentYear, request: { userId: user.id, status: { in: ["APPROVED", "CANCEL_REQUESTED"] } } }, _sum: { days: true } });
        await tx.leaveAnnualBalance.upsert({ where: { userId_year: { userId: user.id, year: currentYear } }, update: {}, create: {
          userId: user.id, year: currentYear, allocated: profile.annualLeave, openingUsed: Math.max(0, profile.leaveUsed - (charged._sum.days ?? 0)), note: "Chuyển quyền phép hiện có trước khi triển khai Allocations.",
        } });
      }
      const rows = await tx.leaveAnnualBalance.findMany({ where: { userId: user.id } });
      for (const row of rows) {
        const transferredOut = rows.find(next => next.year === row.year + 1)?.carried ?? 0;
        const days = Math.max(0, row.allocated + row.carried + row.adjustment - transferredOut);
        const id = `legacy-allocation-${row.id}`;
        await tx.leaveAllocation.upsert({ where: { id }, update: {}, create: {
          id, userId: user.id, name: `Phép năm ${row.year} chuyển từ dữ liệu cũ`, leaveTypeCode: "ANNUAL", type: "REGULAR", status: "APPROVED",
          days, startDate: `${row.year}-01-01`, endDate: `${row.year}-12-31`, createdById: user.id,
          legacyBalanceId: row.id, legacyOpeningUsed: row.openingUsed, reviewedAt: row.createdAt,
          note: "Chuyển đổi kỹ thuật để giữ số dư đã có; cần HR rà soát nguồn cấp và quyền lợi pháp luật. Không phải khoản cấp mới.",
        } });
        await tx.leaveAllocationCredit.upsert({ where: { allocationId_key: { allocationId: id, key: "regular" } }, update: {}, create: {
          allocationId: id, key: "regular", days, effectiveDate: `${row.year}-01-01`, expiresAt: `${row.year}-12-31`,
        } });
      }
      const requests = await tx.leaveRequest.findMany({ where: { userId: user.id, policyDeductAnnualLeave: true }, orderBy: { createdAt: "asc" }, include: { allocationDebits: true } });
      for (const request of requests) {
        await tx.leaveRequest.update({ where: { id: request.id }, data: { balanceTypeCode: "ANNUAL" } });
        if (!request.allocationDebits.length && ["PENDING", "APPROVED", "CANCEL_REQUESTED"].includes(request.status)) {
          await reserveAllocatedLeave(tx, user.id, request.id, "ANNUAL", request.workingDates, request.daysCount);
        }
      }
      await tx.systemSetting.create({ data: { key: `${marker}:${user.id}`, value: "true" } });
      await tx.auditLog.create({ data: { userId: user.id, action: "leave.allocation.legacy_migrate", entityType: "User", entityId: user.id, detail: JSON.stringify({ balances: rows.length, requests: requests.length }) } });
      converted++;
    }, { timeout: 30000 });
    await prisma.systemSetting.upsert({ where: { key: marker }, update: {}, create: { key: marker, value: new Date().toISOString() } });
    process.stdout.write(`Legacy allocations migrated for ${converted} employees.\n`);
  } finally { await prisma.$disconnect(); }
}

main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : "Allocation migration failed"}\n`); process.exitCode = 1; });
