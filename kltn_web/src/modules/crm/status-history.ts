import "server-only";
import type { Prisma, ServiceStatus } from "@prisma/client";
import { ValidationError } from "@/lib/errors";
import { canTransitionCustomerStatus, customerStatusTransitionError } from "./status-schema";

export async function lockCustomerLifecycle(tx: Prisma.TransactionClient, customerId: string) {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(813002, hashtext(${customerId}))) AS lifecycle_lock`;
}

export async function writeCustomerStatus(
  tx: Prisma.TransactionClient,
  customer: { id: string; serviceStatus: ServiceStatus; statusChangedAt?: Date | null },
  status: ServiceStatus,
  userId: string | null,
  event: Omit<Prisma.CustomerStatusHistoryUncheckedCreateInput, "customerId" | "fromStatus" | "toStatus" | "changedById">,
  data: Prisma.CustomerUncheckedUpdateManyInput = {},
) {
  if (!canTransitionCustomerStatus(customer.serviceStatus, status)) {
    throw new ValidationError(customerStatusTransitionError(customer.serviceStatus, status));
  }
  const updated = await tx.customer.updateMany({
    where: { id: customer.id, deletedAt: null, serviceStatus: customer.serviceStatus, statusChangedAt: customer.statusChangedAt },
    data: {
      ...data, serviceStatus: status, statusChangedAt: new Date(), statusEffectiveAt: event.effectiveDate,
      pausedUntil: event.pausedUntil ?? null, pauseReminderAt: event.pauseReminderAt ?? null,
    },
  });
  if (!updated.count) throw new ValidationError("Trạng thái đã thay đổi. Hãy tải lại hồ sơ.");
  await tx.customerStatusHistory.create({
    data: { ...event, customerId: customer.id, fromStatus: customer.serviceStatus, toStatus: status, changedById: userId },
  });
  await tx.auditLog.create({ data: {
    userId, action: "customer.status", entityType: "Customer", entityId: customer.id,
    detail: JSON.stringify({ from: customer.serviceStatus, to: status, reason: event.reasonDetail }),
  } });
}
