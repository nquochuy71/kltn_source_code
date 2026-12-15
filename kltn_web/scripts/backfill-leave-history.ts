import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());

async function main() {
  const { prisma } = await import("../src/lib/db");
  const { ensureLeaveHistory, lockLeaveOwner, syncLegacyLeaveUsed } = await import("../src/modules/hr/leave-balances");
  const { resolveLeaveReviewer } = await import("../src/modules/hr/leave-routing");
  const { reconcileLeaveAttendance } = await import("../src/modules/timekeeping/leave-attendance");
  const { ValidationError, ForbiddenError } = await import("../src/lib/errors");
  let owners = 0, assigned = 0, awaitingConfiguration = 0;
  try {
    const users = await prisma.user.findMany({ where: { OR: [{ employeeProfile: { isNot: null } }, { leaveRequests: { some: {} } }] }, select: { id: true } });
    for (const user of users) {
      await prisma.$transaction(async tx => {
        await lockLeaveOwner(tx, user.id); await ensureLeaveHistory(tx, user.id);
        const pending = await tx.leaveRequest.findMany({ where: { userId: user.id, assignedApproverId: null, status: { in: ["PENDING", "CANCEL_REQUESTED"] } } });
        let reviewer: { id: string; name: string } | null = null;
        if (pending.length) {
          try { reviewer = await resolveLeaveReviewer(user.id); }
          catch (error) { if (error instanceof ValidationError || error instanceof ForbiddenError) awaitingConfiguration += pending.length; else throw error; }
        }
        if (reviewer) for (const request of pending) {
          await tx.leaveRequest.update({ where: { id: request.id }, data: { assignedApproverId: reviewer.id } });
          await tx.notification.upsert({ where: { dedupeKey: `leave-backfill:${request.id}` }, update: {}, create: {
            userId: reviewer.id, title: "Có đơn nghỉ phép cần xử lý", body: "Đơn đang chờ được chuyển đến bạn sau khi cập nhật quy trình nghỉ phép.",
            link: "/hr/nghi-phep/phe-duyet", type: "LEAVE_REQUEST", entityType: "LeaveRequest", entityId: request.id, dedupeKey: `leave-backfill:${request.id}`,
          } });
          await tx.auditLog.create({ data: { userId: user.id, action: "leave.request.route_backfill", entityType: "LeaveRequest", entityId: request.id, detail: JSON.stringify({ assignedApproverId: reviewer.id }) } });
          assigned++;
        }
        const approved = await tx.leaveRequest.findMany({ where: { userId: user.id, status: { in: ["APPROVED", "CANCEL_REQUESTED"] } }, select: { startDate: true, endDate: true } });
        for (const request of approved) await reconcileLeaveAttendance(tx, user.id, request.startDate, request.endDate);
        await syncLegacyLeaveUsed(tx, user.id);
      }, { timeout: 30000 });
      owners++;
    }
    process.stdout.write(`Leave backfill complete: ${owners} owners, ${assigned} routed requests, ${awaitingConfiguration} requests need reviewer configuration.\n`);
  } finally { await prisma.$disconnect(); }
}
main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : "Leave backfill failed"}\n`); process.exitCode = 1; });
